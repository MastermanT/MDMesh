package com.mdmesh.proto

import org.junit.Assert.assertEquals
import org.junit.Test

class WifiNetworksTest {

    @Test
    fun `list result round-trips`() {
        val r = WifiNetworksResult(
            networks = listOf(
                WifiNetwork(
                    networkId = 3, ssid = "Office", security = "wpa", hidden = true, macRandomization = "none",
                    proxy = WifiProxy(host = "proxy.lan", port = 3128, exclusions = listOf("*.lan")), connected = true,
                ),
                WifiNetwork(
                    networkId = 4, ssid = "Guest", security = "open", proxy = WifiProxy(pacUrl = "http://p/w.pac"),
                ),
            ),
        )
        val json = ProtocolJson.json.encodeToString(WifiNetworksResult.serializer(), r)
        assertEquals(r, ProtocolJson.json.decodeFromString(WifiNetworksResult.serializer(), json))
    }

    @Test
    fun `defaults are left out of the wire form`() {
        val json = ProtocolJson.json.encodeToString(
            WifiNetworksResult.serializer(),
            WifiNetworksResult(listOf(WifiNetwork(networkId = 1, ssid = "Home", security = "wpa3"))),
        )
        assertEquals("""{"networks":[{"networkId":1,"ssid":"Home","security":"wpa3"}]}""", json)
        assertEquals(
            """{"locationOff":true}""",
            ProtocolJson.json.encodeToString(WifiNetworksResult.serializer(), WifiNetworksResult(locationOff = true)),
        )
    }

    @Test
    fun `wifiNetworks is advertised as a device action`() {
        assertEquals(true, DeviceAction.WIFI_NETWORKS_KEY in DeviceAction.ADVERTISED_KEYS)
    }
}
