package com.mdmesh.proto

import kotlinx.serialization.Serializable

/**
 * One saved Wi-Fi network as reported by `wifi.list` (protocol 1.13). Android never gives an app a saved password, so
 * there is none here.
 *
 * @property networkId Android's id for the saved network (stable until it is removed).
 * @property ssid the network name, without Android's quotes; a name that isn't UTF-8 stays in Android's hex form.
 * @property security `open`, `wep`, `wpa` (personal, WPA/WPA2), `wpa3` (personal, SAE only), `owe` (enhanced open),
 *   `eap` (enterprise) or `other`.
 * @property hidden the network doesn't broadcast its name (`hiddenSSID`).
 * @property macRandomization `none` (device MAC), `persistent`, `nonPersistent` or `auto`; null below Android 13,
 *   where an app can't read it.
 * @property proxy the network's proxy; null when it has none.
 * @property connected the device is connected to this network now.
 */
@Serializable
data class WifiNetwork(
    val networkId: Int,
    val ssid: String,
    val security: String,
    val hidden: Boolean = false,
    val macRandomization: String? = null,
    val proxy: WifiProxy? = null,
    val connected: Boolean = false,
)

/** A network's proxy: [host] and [port] (with [exclusions]) for a manual proxy, or [pacUrl] for a PAC file. */
@Serializable
data class WifiProxy(
    val host: String? = null,
    val port: Int? = null,
    val exclusions: List<String> = emptyList(),
    val pacUrl: String? = null,
)

/**
 * Result payload of `wifi.list` (carried as JSON in the command-result `detail`). [locationOff]: Location is turned
 * off on the device, so Android returns no networks at all; [networks] is then empty and says nothing.
 */
@Serializable
data class WifiNetworksResult(
    val networks: List<WifiNetwork> = emptyList(),
    val locationOff: Boolean = false,
)

/**
 * The saved networks as a check-in reports them (protocol 1.13), so the console's Wi-Fi tab stays current without a
 * `wifi.list`. [hash] identifies the list (`connected` left out, as it changes with every network switch); [networks]
 * comes only when the hash differs from the last one the server took. [locationOff]: Android listed nothing because
 * Location is off, so there is no hash and no list, and the server keeps the last one.
 */
@Serializable
data class WifiNetworksReport(
    val hash: String? = null,
    val networks: List<WifiNetwork>? = null,
    val locationOff: Boolean = false,
)
