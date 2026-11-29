package com.mdmesh.core.device

import android.Manifest
import android.app.Application
import android.content.Context
import android.location.LocationManager
import android.net.ProxyInfo
import android.net.Uri
import android.net.wifi.WifiConfiguration
import android.net.wifi.WifiConfiguration.KeyMgmt
import android.net.wifi.WifiManager
import androidx.test.core.app.ApplicationProvider
import com.mdmesh.proto.WifiNetwork
import com.mdmesh.proto.WifiProxy
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowWifiInfo
import java.util.BitSet

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SavedWifiNetworksTest {
    private val app: Application = ApplicationProvider.getApplicationContext()
    private val wifi = app.getSystemService(Context.WIFI_SERVICE) as WifiManager
    private val location = app.getSystemService(Context.LOCATION_SERVICE) as LocationManager

    @Before fun deviceOwnerWithLocation() {
        shadowOf(app).grantPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        shadowOf(location).setLocationEnabled(true)
    }

    private fun networks(owner: Boolean = true) = SavedWifiNetworks(app, isDeviceOwner = { owner })

    @Suppress("DEPRECATION")
    private fun save(ssid: String, configure: WifiConfiguration.() -> Unit = {}): Int =
        wifi.addNetwork(WifiConfiguration().apply { SSID = "\"$ssid\""; configure() })

    @Suppress("DEPRECATION")
    @Test fun `lists every saved network with its settings`() {
        val office = save("Office") {
            allowedKeyManagement.set(KeyMgmt.WPA_PSK)
            hiddenSSID = true
            macRandomizationSetting = WifiConfiguration.RANDOMIZATION_NONE
            httpProxy = ProxyInfo.buildDirectProxy("proxy.lan", 3128, listOf("*.lan"))
        }
        val guest = save("Guest") {
            allowedKeyManagement.set(KeyMgmt.NONE)
            httpProxy = ProxyInfo.buildPacProxy(Uri.parse("http://proxy.lan/wpad.pac"))
        }
        shadowOf(wifi).setConnectionInfo(ShadowWifiInfo.newInstance().also { shadowOf(it).setNetworkId(office) })

        val r = networks().read()

        assertFalse(r.locationOff)
        assertEquals(
            listOf(
                WifiNetwork(
                    networkId = office, ssid = "Office", security = "wpa", hidden = true, macRandomization = "none",
                    proxy = WifiProxy(host = "proxy.lan", port = 3128, exclusions = listOf("*.lan")), connected = true,
                ),
                WifiNetwork(
                    networkId = guest, ssid = "Guest", security = "open", macRandomization = "auto",
                    proxy = WifiProxy(pacUrl = "http://proxy.lan/wpad.pac"),
                ),
            ),
            r.networks.sortedBy { it.networkId },
        )
    }

    @Test fun `Location off is reported, not an empty list`() {
        save("Office")
        shadowOf(location).setLocationEnabled(false)
        val r = networks().read()
        assertTrue(r.locationOff)
        assertTrue(r.networks.isEmpty())
    }

    @Test fun `refuses with the reason when not Device Owner`() {
        assertRefused(SavedWifiNetworks.NOT_DEVICE_OWNER) { networks(owner = false).read() }
    }

    @Test fun `refuses with the reason without the location permission`() {
        shadowOf(app).denyPermissions(Manifest.permission.ACCESS_FINE_LOCATION)
        assertRefused(SavedWifiNetworks.NO_LOCATION_PERMISSION) { networks().read() }
    }

    @Test fun `security type from the key management bits`() {
        fun security(vararg bits: Int, wep: Boolean = false) =
            SavedWifiNetworks.securityOf(BitSet().apply { bits.forEach(::set) }, wep)
        assertEquals("open", security())
        assertEquals("open", security(KeyMgmt.NONE))
        assertEquals("wep", security(KeyMgmt.NONE, wep = true))
        assertEquals("wpa", security(KeyMgmt.WPA_PSK))
        assertEquals("wpa", security(KeyMgmt.WPA_PSK, KeyMgmt.SAE)) // WPA2/WPA3 transition
        assertEquals("wpa3", security(KeyMgmt.SAE))
        assertEquals("owe", security(KeyMgmt.OWE))
        assertEquals("eap", security(KeyMgmt.WPA_EAP, KeyMgmt.IEEE8021X))
        assertEquals("eap", security(KeyMgmt.SUITE_B_192))
        assertEquals("other", security(KeyMgmt.WAPI_PSK))
    }

    @Test fun `names lose Android's quotes, hex names stay`() {
        assertEquals("Home", SavedWifiNetworks.unquote("\"Home\""))
        assertEquals("486f6d65", SavedWifiNetworks.unquote("486f6d65"))
    }

    @Test fun `connected by id, by name when Android hides the id`() {
        assertTrue(SavedWifiNetworks.isConnected(3, "Office", currentId = 3, currentSsid = null))
        assertFalse(SavedWifiNetworks.isConnected(4, "Office", currentId = 3, currentSsid = "Office"))
        assertTrue(SavedWifiNetworks.isConnected(4, "Office", currentId = -1, currentSsid = "Office"))
        assertFalse(SavedWifiNetworks.isConnected(4, "Office", currentId = -1, currentSsid = null))
    }

    private fun assertRefused(reason: String, block: () -> Unit) {
        try {
            block()
            fail("expected a refusal")
        } catch (e: IllegalStateException) {
            assertEquals(reason, e.message)
        }
    }
}
