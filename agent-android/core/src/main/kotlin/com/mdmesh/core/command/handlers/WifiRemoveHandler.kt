package com.mdmesh.core.command.handlers

import com.mdmesh.core.command.CommandHandler
import com.mdmesh.core.command.CommandResults
import com.mdmesh.proto.CommandEnvelope
import com.mdmesh.proto.CommandResult
import com.mdmesh.proto.DeviceAction
import com.mdmesh.proto.ProtocolJson
import com.mdmesh.proto.WifiNetworksResult
import kotlinx.serialization.Serializable

/**
 * `wifi.remove` (protocol 1.13): removes a saved network ([remove] is
 * [com.mdmesh.core.device.WifiNetworkWriter.remove]). Refused while it is the device's only connection
 * ([isOnlyConnection]): removing it would cut the device off from the server. The result detail is the list as it is
 * now ([WifiListHandler.doneWithList]).
 */
class WifiRemoveHandler(
    private val remove: (Int) -> Unit,
    private val isOnlyConnection: (networkId: Int, ssid: String?) -> Boolean,
    private val read: () -> WifiNetworksResult,
) : CommandHandler {

    override val type: String = DeviceAction.WIFI_REMOVE

    /** [ssid] finds the network the device is on when Android hides the connection's network id. */
    @Serializable
    private data class Payload(val networkId: Int, val ssid: String? = null)

    override suspend fun handle(command: CommandEnvelope): CommandResult = runCatching {
        val p = payload(command)
        check(!isOnlyConnection(p.networkId, p.ssid)) { ONLY_CONNECTION }
        remove(p.networkId)
        WifiListHandler.doneWithList(command, read)
    }.getOrElse { CommandResults.failed(command, it.message ?: "could not remove the network") }

    private fun payload(command: CommandEnvelope): Payload = runCatching {
        ProtocolJson.json.decodeFromJsonElement(Payload.serializer(), checkNotNull(command.payload))
    }.getOrElse { throw IllegalStateException("the network to remove is missing or unreadable") }

    companion object {
        const val ONLY_CONNECTION =
            "the device is connected to this network and has no other connection: removing it would cut the device off"
    }
}
