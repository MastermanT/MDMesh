package com.mdmesh.core.command

import com.mdmesh.core.command.handlers.WifiRemoveHandler
import com.mdmesh.core.command.handlers.WifiSaveHandler
import com.mdmesh.proto.CommandEnvelope
import com.mdmesh.proto.CommandStatus
import com.mdmesh.proto.ProtocolJson
import com.mdmesh.proto.WifiNetwork
import com.mdmesh.proto.WifiNetworkSpec
import com.mdmesh.proto.WifiNetworksResult
import kotlinx.coroutines.test.runTest
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** `wifi.save` and `wifi.remove`: what they hand the writer, what they answer, and when remove refuses. */
class WifiEditHandlersTest {
    private val after = WifiNetworksResult(listOf(WifiNetwork(networkId = 7, ssid = "Office", security = "wpa")))

    private fun command(type: String, payload: String?) = CommandEnvelope(
        commandId = "w1", issuedAt = "2026-01-01T00:00:00Z", type = type,
        payload = payload?.let { ProtocolJson.json.parseToJsonElement(it).jsonObject },
    )

    private fun listIn(detail: String?) = ProtocolJson.json.decodeFromString(WifiNetworksResult.serializer(), detail!!)

    @Test fun `save hands over the network and answers with the list after it`() = runTest {
        val saved = mutableListOf<WifiNetworkSpec>()
        val r = WifiSaveHandler(save = { saved += it; 7 }, read = { after })
            .handle(command("wifi.save", """{"ssid":"Office","security":"wpa","password":"correct horse"}"""))
        assertEquals(CommandStatus.DONE, r.status)
        assertEquals(listOf(WifiNetworkSpec("Office", "wpa", "correct horse")), saved)
        assertEquals(after, listIn(r.detail))
    }

    @Test fun `save fails with the writer's reason, or when there is no network`() = runTest {
        val refused = WifiSaveHandler(save = { error("an open network takes no password") }, read = { after })
            .handle(command("wifi.save", """{"ssid":"Guest","security":"open","password":"x"}"""))
        assertEquals(CommandStatus.FAILED, refused.status)
        assertEquals("an open network takes no password", refused.detail)
        val empty = WifiSaveHandler(save = { 1 }, read = { after }).handle(command("wifi.save", null))
        assertEquals(CommandStatus.FAILED, empty.status)
    }

    @Test fun `a list that can't be read after a change still reports the change done`() = runTest {
        val r = WifiSaveHandler(save = { 1 }, read = { error("Location off") })
            .handle(command("wifi.save", """{"ssid":"Guest","security":"open"}"""))
        assertEquals(CommandStatus.DONE, r.status)
        assertNull(r.detail)
    }

    @Test fun `remove removes the network and answers with the list after it`() = runTest {
        val removed = mutableListOf<Int>()
        val r = WifiRemoveHandler(remove = { removed += it }, isOnlyConnection = { _, _ -> false }, read = { after })
            .handle(command("wifi.remove", """{"networkId":3,"ssid":"Old"}"""))
        assertEquals(CommandStatus.DONE, r.status)
        assertEquals(listOf(3), removed)
        assertEquals(after, listIn(r.detail))
    }

    @Test fun `remove refuses the device's only connection, and asks with the id and name`() = runTest {
        val removed = mutableListOf<Int>()
        var asked: Pair<Int, String?>? = null
        val r = WifiRemoveHandler(
            remove = { removed += it },
            isOnlyConnection = { id, ssid -> asked = id to ssid; true },
            read = { after },
        ).handle(command("wifi.remove", """{"networkId":7,"ssid":"Office"}"""))
        assertEquals(CommandStatus.FAILED, r.status)
        assertEquals(WifiRemoveHandler.ONLY_CONNECTION, r.detail)
        assertEquals(7 to "Office", asked)
        assertTrue(removed.isEmpty())
    }

    @Test fun `remove without a network id fails`() = runTest {
        val r = WifiRemoveHandler(remove = {}, isOnlyConnection = { _, _ -> false }, read = { after })
            .handle(command("wifi.remove", JsonObject(emptyMap()).toString()))
        assertEquals(CommandStatus.FAILED, r.status)
    }
}
