package com.mdmesh.core.command.handlers

import com.mdmesh.core.command.CommandHandler
import com.mdmesh.core.command.CommandResults
import com.mdmesh.proto.CommandEnvelope
import com.mdmesh.proto.CommandResult
import com.mdmesh.proto.DeviceAction
import com.mdmesh.proto.ProtocolJson
import com.mdmesh.proto.WifiNetworkSpec
import com.mdmesh.proto.WifiNetworksResult

/**
 * `wifi.save` (protocol 1.13): saves the payload's [WifiNetworkSpec] on the device ([save] is
 * [com.mdmesh.core.device.WifiNetworkWriter.add]); a saved network with the same name and security is updated. The
 * result detail is the list as it is now ([WifiListHandler.doneWithList]).
 */
class WifiSaveHandler(
    private val save: (WifiNetworkSpec) -> Int,
    private val read: () -> WifiNetworksResult,
) : CommandHandler {

    override val type: String = DeviceAction.WIFI_SAVE

    override suspend fun handle(command: CommandEnvelope): CommandResult = runCatching {
        save(spec(command))
        WifiListHandler.doneWithList(command, read)
    }.getOrElse { CommandResults.failed(command, it.message ?: "could not save the network") }

    private fun spec(command: CommandEnvelope): WifiNetworkSpec = runCatching {
        ProtocolJson.json.decodeFromJsonElement(WifiNetworkSpec.serializer(), checkNotNull(command.payload))
    }.getOrElse { throw IllegalStateException("the network to save is missing or unreadable") }
}
