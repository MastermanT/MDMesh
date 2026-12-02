package com.mdmesh.core.sync

import com.mdmesh.proto.WifiNetwork
import com.mdmesh.proto.WifiNetworksReport
import com.mdmesh.proto.WifiNetworksResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The saved networks on each check-in: the hash always, the list only when it changed since the server took it. */
class WifiNetworksReporterTest {

    private val office = WifiNetwork(networkId = 1, ssid = "Office", security = "wpa", connected = true)
    private val guest = WifiNetwork(networkId = 2, ssid = "Guest", security = "open")

    private fun reporter(
        accepted: AcceptedWifiHash = InMemoryAcceptedWifiHash(),
        read: () -> WifiNetworksResult,
    ) = SavedWifiNetworksReporter(read, accepted)

    @Test
    fun `the hash ignores the order and which network is connected`() {
        val a = reporter { WifiNetworksResult(listOf(office, guest)) }.report()
        val swapped = listOf(guest.copy(connected = true), office.copy(connected = false))
        val b = reporter { WifiNetworksResult(swapped) }.report()
        assertNotNull(a?.hash)
        assertEquals(a?.hash, b?.hash)
        val c = reporter { WifiNetworksResult(listOf(office, guest.copy(hidden = true))) }.report()
        assertNotEquals(a?.hash, c?.hash)
    }

    @Test
    fun `sends the list sorted and without connected, until the server took it`() {
        val accepted = InMemoryAcceptedWifiHash()
        val r = reporter(accepted) { WifiNetworksResult(listOf(guest, office)) }

        val first = r.report()
        assertEquals(listOf(1, 2), first?.networks?.map { it.networkId })
        assertTrue(first!!.networks!!.none { it.connected })

        r.answered(first, wanted = null)
        assertEquals(first.hash, accepted.value)
        val second = r.report()
        assertEquals(first.hash, second?.hash)
        assertNull("unchanged: the hash only", second?.networks)
    }

    @Test
    fun `sends the list again once it changed`() {
        var networks = listOf(office)
        val r = reporter { WifiNetworksResult(networks) }
        r.answered(r.report(), wanted = null)

        networks = listOf(office, guest)
        assertEquals(listOf("Office", "Guest"), r.report()?.networks?.map { it.ssid })
    }

    @Test
    fun `forgets the accepted hash when the server wants the list`() {
        val accepted = InMemoryAcceptedWifiHash()
        val r = reporter(accepted) { WifiNetworksResult(listOf(office)) }
        r.answered(r.report(), wanted = null)
        val hashOnly = r.report()
        assertNull(hashOnly?.networks)

        r.answered(hashOnly, wanted = true)
        assertNull(accepted.value)
        assertNotNull(r.report()?.networks)
    }

    @Test
    fun `a check-in that carried only the hash doesn't change what was accepted`() {
        val accepted = InMemoryAcceptedWifiHash().apply { value = "older" }
        val r = reporter(accepted) { WifiNetworksResult(listOf(office)) }
        r.answered(WifiNetworksReport(hash = "other"), wanted = null)
        assertEquals("older", accepted.value)
    }

    @Test
    fun `Location off is reported without a hash or a list`() {
        val report = reporter { WifiNetworksResult(locationOff = true) }.report()
        assertEquals(WifiNetworksReport(locationOff = true), report)
        assertNull(report?.hash)
    }

    @Test
    fun `nothing is reported when the networks can't be read`() {
        assertNull(reporter { throw IllegalStateException("not device owner") }.report())
        assertNull(WifiNetworksReporter.NONE.report())
    }
}
