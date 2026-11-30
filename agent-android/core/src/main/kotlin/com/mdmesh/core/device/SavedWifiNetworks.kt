package com.mdmesh.core.device

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.LocationManager
import android.net.Uri
import android.net.wifi.WifiConfiguration
import android.net.wifi.WifiConfiguration.KeyMgmt
import android.net.wifi.WifiManager
import android.os.Build
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import com.mdmesh.proto.WifiNetwork
import com.mdmesh.proto.WifiNetworksResult
import com.mdmesh.proto.WifiProxy
import java.util.BitSet

/**
 * The device's saved Wi-Fi networks, for `wifi.list`. `WifiManager.getConfiguredNetworks` is deprecated in API 29 but
 * the Device Owner is exempt, and it then sees every saved network, the user's own too, with the passwords masked.
 * Android also needs a location permission and Location turned on, or it returns an empty list without an error: so
 * Location off is reported as such ([WifiNetworksResult.locationOff]), and a missing permission as a failure.
 *
 * @throws IllegalStateException from [read], with a reason for the console, when the list can't be read at all.
 */
class SavedWifiNetworks(
    private val context: Context,
    private val isDeviceOwner: () -> Boolean,
) {

    @Suppress("DEPRECATION") // getConfiguredNetworks, connectionInfo: Device Owners are exempt (see the class doc)
    @SuppressLint("MissingPermission") // checked just before
    fun read(): WifiNetworksResult {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            ?: throw IllegalStateException(NO_WIFI)
        check(isDeviceOwner()) { NOT_DEVICE_OWNER }
        check(hasFineLocation()) { NO_LOCATION_PERMISSION }
        if (!isLocationOn()) return WifiNetworksResult(locationOff = true)
        val networks = wifi.configuredNetworks.orEmpty().map { c ->
            val ssid = unquote(c.SSID.orEmpty())
            WifiNetwork(
                networkId = c.networkId,
                ssid = ssid,
                security = securityOf(c.allowedKeyManagement, hasWepKey = c.wepKeys?.firstOrNull() != null),
                hidden = c.hiddenSSID,
                macRandomization = macRandomizationOf(c),
                proxy = proxyOf(c),
                connected = isConnectedTo(c.networkId, ssid),
            )
        }
        return WifiNetworksResult(networks)
    }

    /** The device is connected to the saved network [networkId] (named [ssid]) now. */
    @Suppress("DEPRECATION") // connectionInfo: Device Owners are exempt (see the class doc)
    fun isConnectedTo(networkId: Int, ssid: String?): Boolean {
        val wifi = context.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
        val current = wifi?.connectionInfo
        val currentSsid = current?.ssid?.let(::unquote)?.takeIf { it != UNKNOWN_SSID }
        return isConnected(networkId, ssid.orEmpty(), current?.networkId ?: -1, currentSsid)
    }

    private fun hasFineLocation(): Boolean =
        ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) ==
            PackageManager.PERMISSION_GRANTED

    private fun isLocationOn(): Boolean {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
        return LocationManagerCompat.isLocationEnabled(lm)
    }

    private fun macRandomizationOf(c: WifiConfiguration): String? =
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            macRandomizationName(c.macRandomizationSetting)
        } else {
            null
        }

    private fun proxyOf(c: WifiConfiguration): WifiProxy? {
        val p = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) c.httpProxy else null
        val pac = p?.pacFileUrl?.takeIf { it != Uri.EMPTY }?.toString()
        val host = p?.host?.takeIf { it.isNotEmpty() }
        return when {
            pac != null -> WifiProxy(pacUrl = pac)
            host != null -> WifiProxy(host, p.port.takeIf { it > 0 }, p.exclusionList?.toList().orEmpty())
            else -> null
        }
    }

    companion object {
        const val NO_WIFI = "this device has no Wi-Fi"
        const val NOT_DEVICE_OWNER = "MDMesh is not Device Owner: Android lists saved networks only to the Device Owner"
        const val NO_LOCATION_PERMISSION =
            "MDMesh has no location permission: Android lists saved networks only to an app that has it"

        private const val UNKNOWN_SSID = "<unknown ssid>"

        /** Android quotes a UTF-8 name (`"Home"`); a name that isn't UTF-8 comes as bare hex and stays so. */
        fun unquote(ssid: String): String =
            if (ssid.length >= 2 && ssid.startsWith('"') && ssid.endsWith('"')) ssid.drop(1).dropLast(1) else ssid

        /**
         * The security type from the key-management bits, strongest family first. A WPA2/WPA3 transition network has
         * both PSK and SAE and reads as `wpa`, as Android's own settings show it.
         */
        @Suppress("DEPRECATION") // KeyMgmt bits: still how Android reports a saved network's security
        @SuppressLint("InlinedApi") // int constants, compiled in: on older Android the bit is simply never set
        fun securityOf(keyMgmt: BitSet, hasWepKey: Boolean): String {
            fun has(vararg bits: Int) = bits.any { keyMgmt.get(it) }
            return when {
                has(KeyMgmt.WPA_EAP, KeyMgmt.IEEE8021X, KeyMgmt.FT_EAP, KeyMgmt.WPA_EAP_SHA256) -> "eap"
                has(KeyMgmt.SUITE_B_192) -> "eap"
                has(KeyMgmt.OWE) -> "owe"
                has(KeyMgmt.WPA_PSK, KeyMgmt.FT_PSK, KeyMgmt.WPA_PSK_SHA256) -> "wpa"
                has(KeyMgmt.SAE) -> "wpa3"
                hasWepKey -> "wep"
                keyMgmt.isEmpty || has(KeyMgmt.NONE) -> "open"
                else -> "other"
            }
        }

        /** `WifiConfiguration.RANDOMIZATION_*` (API 33) by name. */
        @SuppressLint("InlinedApi") // int constants, compiled in; only called on API 33+
        fun macRandomizationName(setting: Int): String? = when (setting) {
            WifiConfiguration.RANDOMIZATION_NONE -> "none"
            WifiConfiguration.RANDOMIZATION_PERSISTENT -> "persistent"
            WifiConfiguration.RANDOMIZATION_NON_PERSISTENT -> "nonPersistent"
            WifiConfiguration.RANDOMIZATION_AUTO -> "auto"
            else -> null
        }

        /** By network id when Android gives one, else by name (Android 12+ may hide the id from an app). */
        fun isConnected(networkId: Int, ssid: String, currentId: Int, currentSsid: String?): Boolean =
            if (currentId != -1) networkId == currentId else currentSsid != null && ssid == currentSsid
    }
}
