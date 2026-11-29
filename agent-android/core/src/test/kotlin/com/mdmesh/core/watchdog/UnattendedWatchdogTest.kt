package com.mdmesh.core.watchdog

import com.mdmesh.core.telemetry.EventSink
import com.mdmesh.core.watchdog.UnattendedWatchdog.Companion.HOUR_MS
import com.mdmesh.core.watchdog.UnattendedWatchdog.Companion.REBOOT_AFTER_WIFI_MS
import com.mdmesh.core.watchdog.UnattendedWatchdog.Step
import com.mdmesh.proto.EventType
import com.mdmesh.proto.TelemetryEventDto
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class UnattendedWatchdogTest {

    private class Events : EventSink {
        val details = mutableListOf<String?>()
        override fun record(type: String, detail: String?) {
            assertEquals(EventType.WATCHDOG, type)
            details += detail
        }
        override fun drain(max: Int): List<TelemetryEventDto> = emptyList()
        override fun restore(events: List<TelemetryEventDto>) = Unit
    }

    private class Actions(var wifiOn: Boolean = true, var refuseReboot: Boolean = false) : UnattendedWatchdog.Actions {
        var wifiRestarts = 0
        var reboots = 0
        override suspend fun restartWifi(): Boolean {
            if (!wifiOn) return false
            wifiRestarts++
            return true
        }
        override fun reboot() {
            check(!refuseReboot) { "call in progress" }
            reboots++
        }
    }

    private var now = 1_000 * HOUR_MS
    private val state = InMemoryWatchdogState()
    private val actions = Actions()
    private val events = Events()
    private val watchdog = UnattendedWatchdog(state, actions, events) { now }

    private val lastOk = now

    @Test
    fun `off, never checked in, or within the hours does nothing`() = runTest {
        now += 7 * HOUR_MS
        assertNull(watchdog.check(null, lastOk))
        assertNull(watchdog.check(0, lastOk))
        assertNull(watchdog.check(6, null))
        assertNull(watchdog.check(8, lastOk))
        assertEquals(0, actions.wifiRestarts)
        assertEquals(emptyList<String?>(), events.details)
    }

    @Test
    fun `restarts Wi-Fi first, then reboots half an hour later, once`() = runTest {
        now += 6 * HOUR_MS
        assertEquals(Step.WIFI_RESTARTED, watchdog.check(6, lastOk))
        assertEquals(listOf("Wi-Fi restarted: no contact with the server for 6 h"), events.details)
        now += REBOOT_AFTER_WIFI_MS - 1
        assertNull(watchdog.check(6, lastOk))
        now += 1
        assertEquals(Step.REBOOTING, watchdog.check(6, lastOk))
        assertEquals("Rebooting: no contact with the server for 6 h 30 min", events.details.last())
        assertEquals(1, actions.wifiRestarts)
        assertEquals(1, actions.reboots)
    }

    @Test
    fun `after a reboot the hours count again, and a second reboot waits a day`() = runTest {
        now += 6 * HOUR_MS
        watchdog.check(6, lastOk)
        now += REBOOT_AFTER_WIFI_MS
        watchdog.check(6, lastOk)
        // The server is still down: 6 h after the reboot Wi-Fi is restarted again, but no reboot within 24 h.
        now += 6 * HOUR_MS
        assertEquals(Step.WIFI_RESTARTED, watchdog.check(6, lastOk))
        now += REBOOT_AFTER_WIFI_MS
        assertNull(watchdog.check(6, lastOk))
        now += 18 * HOUR_MS
        assertEquals(Step.REBOOTING, watchdog.check(6, lastOk))
        assertEquals(2, actions.reboots)
    }

    @Test
    fun `a check-in after the Wi-Fi restart starts over`() = runTest {
        now += 6 * HOUR_MS
        watchdog.check(6, lastOk)
        val reached = now + 60_000L
        now += REBOOT_AFTER_WIFI_MS
        assertNull(watchdog.check(6, reached))
        assertEquals(0, actions.reboots)
    }

    @Test
    fun `Wi-Fi that is off is left off and the reboot still follows`() = runTest {
        actions.wifiOn = false
        now += 2 * HOUR_MS
        assertEquals(Step.WIFI_RESTARTED, watchdog.check(2, lastOk))
        assertEquals(
            "Wi-Fi left as it is (off, or the restart was refused): no contact with the server for 2 h",
            events.details.single(),
        )
        now += REBOOT_AFTER_WIFI_MS
        assertEquals(Step.REBOOTING, watchdog.check(2, lastOk))
    }

    @Test
    fun `a refused reboot is recorded and tried again on the next heartbeat`() = runTest {
        actions.refuseReboot = true
        now += 6 * HOUR_MS
        watchdog.check(6, lastOk)
        now += REBOOT_AFTER_WIFI_MS
        assertNull(watchdog.check(6, lastOk))
        assertEquals("Reboot refused: call in progress", events.details.last())
        assertNull(state.rebootAtMs)
        actions.refuseReboot = false
        now += 10 * 60_000L
        assertEquals(Step.REBOOTING, watchdog.check(6, lastOk))
    }

    @Test
    fun `a clock that went back waits for a real check-in`() = runTest {
        assertNull(watchdog.check(6, now + 48 * HOUR_MS))
    }

    @Test
    fun `durations read as hours and minutes`() {
        assertEquals("45 min", UnattendedWatchdog.duration(45 * 60_000L))
        assertEquals("2 h", UnattendedWatchdog.duration(2 * HOUR_MS))
        assertEquals("6 h 30 min", UnattendedWatchdog.duration(6 * HOUR_MS + 30 * 60_000L))
    }
}
