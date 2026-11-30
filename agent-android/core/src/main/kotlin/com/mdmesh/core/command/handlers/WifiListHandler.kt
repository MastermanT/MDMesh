package com.mdmesh.core.command.handlers

import com.mdmesh.core.command.CommandHandler
import com.mdmesh.core.command.CommandResults
import com.mdmesh.proto.CommandEnvelope
import com.mdmesh.proto.CommandResult
import com.mdmesh.proto.DeviceAction
import com.mdmesh.proto.ProtocolJson
import com.mdmesh.proto.WifiNetworksResult

/**
 * `wifi.list` (protocol 1.13): the saved Wi-Fi networks for the console's Wi-Fi tab, as JSON ([WifiNetworksResult]) in
 * the command-result `detail`, read back from command history like `apps.scan`. [read] is
 * [com.mdmesh.core.device.SavedWifiNetworks.read]; its exception message is the failure the console shows.
 */
class WifiListHandler(private val read: () -> WifiNetworksResult) : CommandHandler {

    override val type: String = DeviceAction.WIFI_LIST

    override suspend fun handle(command: CommandEnvelope): CommandResult {
        val result = runCatching(read)
            .getOrElse { return CommandResults.failed(command, it.message ?: "could not read the saved networks") }
        return CommandResults.done(command, encode(result))
    }

    companion object {
        fun encode(result: WifiNetworksResult): String =
            ProtocolJson.json.encodeToString(WifiNetworksResult.serializer(), result)

        /**
         * `done` after a change ([WifiSaveHandler], [WifiRemoveHandler]), with the list as it is now when it can be
         * read, so the console's Wi-Fi tab shows the change without asking again.
         */
        fun doneWithList(command: CommandEnvelope, read: () -> WifiNetworksResult): CommandResult =
            CommandResults.done(command, runCatching(read).getOrNull()?.let(::encode))
    }
}
