package com.mdmesh.core.watchdog

import android.content.Context
import com.mdmesh.core.telemetry.EventSink
import com.mdmesh.policy.wifi.DpmHandle
import com.mdmesh.policy.wifi.WifiRadio
import com.mdmesh.proto.EventType
import kotlinx.coroutines.delay

/**
 * The configuration's unattended watchdog (protocol 1.13, `config.apply` section `watchdog`): heals a device nobody is
 * standing next to when it has not reached the server for a number of hours. Called from the agent's heartbeat (about
 * every 10 minutes, with or without a network), so it has no loop of its own.
 *
 *  1. After that many hours without a check-in it restarts Wi-Fi (off, then on), if Wi-Fi is on: a stuck Wi-Fi stack
 *     is the usual cause on boxes that stay up for months.
 *  2. [REBOOT_AFTER_WIFI_MS] later, still without a check-in, it reboots the device, at most once per
 *     [MIN_REBOOT_INTERVAL_MS], so a server that is down for a day costs one reboot, not one per heartbeat.
 *
 * The time without the server counts from the last check-in or the last watchdog reboot, whichever is later. Each step
 * is recorded as a `watchdog` event, which reaches the console with the next check-in. A clock that went back
 * restarts the count rather than acting on it.
 */
class UnattendedWatchdog(
    private val state: WatchdogState,
    private val actions: Actions,
    private val events: EventSink,
    private val clock: () -> Long = System::currentTimeMillis,
) {

    /** What the watchdog does on the device. */
    interface Actions {
        /** Turns Wi-Fi off and on again; false when Wi-Fi is off (left as it is) or the platform refused. */
        suspend fun restartWifi(): Boolean

        /** Reboots the device (Device Owner); throws when the platform refuses (a call in progress). */
        fun reboot()
    }

    enum class Step { WIFI_RESTARTED, REBOOTING }

    /**
     * @param hours the configuration's setting, null when the configuration doesn't set one (watchdog off).
     * @param lastCheckInOkMs when a check-in last reached the server (wall clock), null when never.
     * @return the step taken, or null when there was nothing to do.
     */
    suspend fun check(hours: Int?, lastCheckInOkMs: Long?): Step? {
        val now = clock()
        val lastReboot = state.rebootAtMs?.takeIf { it <= now }
        val since = lastCheckInOkMs?.let { maxOf(it, lastReboot ?: 0L) }
        val wifiAt = since?.let { s -> state.wifiRestartAtMs?.takeIf { it in s..now } }
        return when {
            // A check-in "in the future" is from before the clock went back: wait for a real one.
            hours == null || hours <= 0 || since == null || since > now -> null
            now - since < hours * HOUR_MS -> null
            wifiAt == null -> restartWifi(now, now - since)
            now - wifiAt >= REBOOT_AFTER_WIFI_MS &&
                (lastReboot == null || now - lastReboot >= MIN_REBOOT_INTERVAL_MS) -> reboot(now, now - since)
            else -> null
        }
    }

    private suspend fun restartWifi(now: Long, quietMs: Long): Step {
        // Saved first: a process death during the restart must not repeat it on every heartbeat.
        state.wifiRestartAtMs = now
        val restarted = runCatching { actions.restartWifi() }.getOrDefault(false)
        val what = if (restarted) "Wi-Fi restarted" else "Wi-Fi left as it is (off, or the restart was refused)"
        events.record(EventType.WATCHDOG, "$what: no contact with the server for ${duration(quietMs)}")
        return Step.WIFI_RESTARTED
    }

    private fun reboot(now: Long, quietMs: Long): Step? {
        val previous = state.rebootAtMs
        // Saved before the reboot, and the event with it: the device may restart before anything else runs.
        state.rebootAtMs = now
        events.record(EventType.WATCHDOG, "Rebooting: no contact with the server for ${duration(quietMs)}")
        return runCatching {
            actions.reboot()
            Step.REBOOTING
        }.getOrElse {
            // Refused (a call in progress): the next heartbeat tries again.
            state.rebootAtMs = previous
            events.record(EventType.WATCHDOG, "Reboot refused: ${it.message ?: it.javaClass.simpleName}")
            null
        }
    }

    companion object {
        private const val MINUTE_MS: Long = 60L * 1000L
        private const val MINUTES_PER_HOUR = 60L
        const val HOUR_MS: Long = MINUTES_PER_HOUR * MINUTE_MS
        const val REBOOT_AFTER_WIFI_MS: Long = 30L * MINUTE_MS
        const val MIN_REBOOT_INTERVAL_MS: Long = 24L * HOUR_MS

        /** "6 h 20 min", "6 h", "45 min". */
        fun duration(ms: Long): String {
            val minutes = ms / MINUTE_MS
            val h = minutes / MINUTES_PER_HOUR
            val m = minutes % MINUTES_PER_HOUR
            return when {
                h == 0L -> "$m min"
                m == 0L -> "$h h"
                else -> "$h h $m min"
            }
        }
    }
}

/**
 * The watchdog's actions on a real device: Wi-Fi through [WifiRadio] (null when the device has no Wi-Fi), the reboot
 * through the Device Owner API (API 24+, the module floor).
 */
class DeviceWatchdogActions(
    private val radio: WifiRadio?,
    private val handle: DpmHandle,
) : UnattendedWatchdog.Actions {

    override suspend fun restartWifi(): Boolean {
        // Off is left off: the configuration's Wi-Fi radio Off, or a device on Ethernet.
        val off = radio != null && radio.isEnabled() && radio.setEnabled(false)
        if (off) delay(WIFI_OFF_MS)
        return off && radio?.setEnabled(true) == true
    }

    override fun reboot() {
        handle.dpm.reboot(handle.admin)
    }

    private companion object {
        /** Long enough for the Wi-Fi stack to go down before it comes up again. */
        const val WIFI_OFF_MS = 5_000L
    }
}

/** When the watchdog last acted (wall clock), persisted so a reboot doesn't forget it. */
interface WatchdogState {
    var wifiRestartAtMs: Long?
    var rebootAtMs: Long?
}

/** Not persisted: for tests. */
class InMemoryWatchdogState : WatchdogState {
    override var wifiRestartAtMs: Long? = null
    override var rebootAtMs: Long? = null
}

class SharedPrefsWatchdogState(context: Context) : WatchdogState {
    private val prefs = context.applicationContext.getSharedPreferences("mdm_watchdog", Context.MODE_PRIVATE)
    override var wifiRestartAtMs: Long?
        get() = read(KEY_WIFI)
        set(v) = write(KEY_WIFI, v)
    override var rebootAtMs: Long?
        get() = read(KEY_REBOOT)
        set(v) = write(KEY_REBOOT, v)

    private fun read(key: String): Long? = prefs.getLong(key, -1L).takeIf { it >= 0 }

    // commit(), not apply(): the reboot that follows must not lose it.
    private fun write(key: String, v: Long?) {
        prefs.edit().putLong(key, v ?: -1L).commit()
    }

    private companion object {
        const val KEY_WIFI = "wifiRestartAt"
        const val KEY_REBOOT = "rebootAt"
    }
}
