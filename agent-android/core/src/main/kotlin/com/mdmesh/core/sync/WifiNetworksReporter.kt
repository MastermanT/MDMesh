package com.mdmesh.core.sync

import android.content.Context
import com.mdmesh.proto.ProtocolJson
import com.mdmesh.proto.WifiNetwork
import com.mdmesh.proto.WifiNetworksReport
import com.mdmesh.proto.WifiNetworksResult
import kotlinx.serialization.builtins.ListSerializer
import java.security.MessageDigest

/**
 * The saved Wi-Fi networks for each check-in (protocol 1.13): always their hash, the list itself only when it changed
 * since the server last took it, so the console's Wi-Fi tab stays current without a `wifi.list` command.
 */
interface WifiNetworksReporter {
    /** This check-in's report; null leaves it out (the networks can't be read: no Device Owner, no permission). */
    fun report(): WifiNetworksReport?

    /** The server answered the check-in that carried [sent]; [wanted] is its `wifiNetworksWanted`. */
    fun answered(sent: WifiNetworksReport?, wanted: Boolean?)

    companion object {
        /** Reports nothing: for tests that don't look at it. */
        val NONE: WifiNetworksReporter = object : WifiNetworksReporter {
            override fun report(): WifiNetworksReport? = null
            override fun answered(sent: WifiNetworksReport?, wanted: Boolean?) = Unit
        }
    }
}

/** The hash of the last list the server took. Persisted, so a restart doesn't send the list again. */
interface AcceptedWifiHash {
    var value: String?
}

/** Not persisted: for tests. */
class InMemoryAcceptedWifiHash : AcceptedWifiHash {
    override var value: String? = null
}

class SharedPrefsAcceptedWifiHash(context: Context) : AcceptedWifiHash {
    private val prefs = context.applicationContext.getSharedPreferences("mdm_sync", Context.MODE_PRIVATE)
    override var value: String?
        get() = prefs.getString(KEY, null)
        set(v) { prefs.edit().putString(KEY, v).apply() }
    private companion object { const val KEY = "wifiNetworksHash" }
}

/**
 * [WifiNetworksReporter] over [read] (`SavedWifiNetworks.read`, which throws when the list can't be read at all).
 * `connected` is left out of the report: it changes with every network switch, and the console takes the connected
 * network from the telemetry instead.
 */
class SavedWifiNetworksReporter(
    private val read: () -> WifiNetworksResult,
    private val accepted: AcceptedWifiHash,
) : WifiNetworksReporter {

    override fun report(): WifiNetworksReport? = runCatching(read).getOrNull()?.let { result ->
        if (result.locationOff) {
            WifiNetworksReport(locationOff = true)
        } else {
            val networks = result.networks.map { it.copy(connected = false) }.sortedBy { it.networkId }
            val hash = hashOf(networks)
            WifiNetworksReport(hash = hash, networks = networks.takeIf { hash != accepted.value })
        }
    }

    override fun answered(sent: WifiNetworksReport?, wanted: Boolean?) {
        when {
            wanted == true -> accepted.value = null
            sent?.networks != null -> accepted.value = sent.hash
        }
    }

    companion object {
        private val LIST = ListSerializer(WifiNetwork.serializer())

        /** SHA-256 (hex) of the list's protocol JSON. */
        fun hashOf(networks: List<WifiNetwork>): String =
            MessageDigest.getInstance("SHA-256")
                .digest(ProtocolJson.json.encodeToString(LIST, networks).toByteArray(Charsets.UTF_8))
                .joinToString("") { "%02x".format(it) }
    }
}
