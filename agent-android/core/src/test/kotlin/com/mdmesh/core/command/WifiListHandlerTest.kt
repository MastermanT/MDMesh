package com.mdmesh.core.command

import com.mdmesh.core.command.handlers.WifiListHandler
import com.mdmesh.proto.CommandEnvelope
import com.mdmesh.proto.CommandStatus
import com.mdmesh.proto.ProtocolJson
import com.mdmesh.proto.WifiNetwork
import com.mdmesh.proto.WifiNetworksResult
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Test

class WifiListHandlerTest {
    private val list = CommandEnvelope(commandId = "w1", issuedAt = "2026-01-01T00:00:00Z", type = "wifi.list")

    @Test fun `the networks go back as JSON in the detail`() = runTest {
        val networks = WifiNetworksResult(listOf(WifiNetwork(networkId = 1, ssid = "Home", security = "wpa")))
        val r = WifiListHandler { networks }.handle(list)
        assertEquals(CommandStatus.DONE, r.status)
        assertEquals(networks, ProtocolJson.json.decodeFromString(WifiNetworksResult.serializer(), r.detail!!))
    }

    @Test fun `a refusal fails the command with its reason`() = runTest {
        val r = WifiListHandler { throw IllegalStateException("this device has no Wi-Fi") }.handle(list)
        assertEquals(CommandStatus.FAILED, r.status)
        assertEquals("this device has no Wi-Fi", r.detail)
    }
}
