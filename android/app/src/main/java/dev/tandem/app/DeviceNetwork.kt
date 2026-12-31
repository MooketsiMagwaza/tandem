package dev.tandem.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.serialization.json.put

internal data class NetworkPeer(val id: String, val name: String, val kind: String) {
    val label get() = "$name · "+(if (kind=="pc") "PC" else "Phone")+" · "+id.take(4)
}
private fun Obj.peer(): NetworkPeer? {
    val id = str("id") ?: return null
    val kind = str("kind") ?: return null
    return NetworkPeer(id,str("name")?.takeIf { it.isNotBlank() } ?: "Device",kind)
}

// Keep peer addresses, messages and drafts scoped to this connection.
internal class DeviceNetwork(private val send: (Obj)->Boolean) {
    var peers by mutableStateOf<List<NetworkPeer>>(emptyList())
        private set
    var me by mutableStateOf<NetworkPeer?>(null)
        private set
    var selected by mutableStateOf<NetworkPeer?>(null)
        private set
    var draft by mutableStateOf("")
    var pending by mutableStateOf(false)
        private set
    var status by mutableStateOf("")
        private set
    val notes = mutableStateListOf<Pair<String,String>>()
    fun reset() {
        peers=emptyList()
        me=null
        notes.clear()
        pending=false
        choose(null)
    }
    fun open(on: Boolean) {
        reset()
        if (send(frame("network") { put("action",if (on) "open" else "leave") }) && on)
            status="Connecting… If this takes a while, update Tandem on the host."
    }
    fun choose(peer: NetworkPeer?) {
        if (pending) return
        selected=peer
        draft=""
        status=""
    }
    fun post() {
        val to=selected ?: return
        if (pending || to !in peers || draft.isBlank()) return
        if (draft.toByteArray().size>4096) {
            status="Shorten your message to 4 KB or less."
            return
        }
        pending=send(frame("network") { put("action","send"); put("to",to.id); put("text",draft) })
        status=if (pending) "Sending…" else "Offline"
    }
    private fun add(label: String,text: String) {
        notes.add(0,label to text)
        if (notes.size>40) notes.removeAt(notes.lastIndex)
    }
    fun receive(data: Obj) {
        when(data.str("event")) {
            "roster" -> {
                me=data.obj("me")?.peer()
                peers=data.list("peers").orEmpty().mapNotNull { it.peer() }
                if (selected!=null && selected !in peers && !pending) {
                    choose(null)
                    status="That device left."
                } else if (!pending) status=""
            }
            "result" -> if (pending) {
                pending=false
                if (data.flag("ok")==true) {
                    add("To "+selected?.label,draft)
                    draft=""
                    status="Sent to the network"
                } else status="Couldn’t send. Check the device."
                if (selected !in peers) choose(null)
            }
            "message" -> {
                val from=data.obj("from")?.peer() ?: return
                add(from.label,data.str("text") ?: return)
            }
            "failed" -> { reset(); status="Network unavailable. Try reconnecting." }
        }
    }
}

@Composable internal fun NetworkPanel(back: ()->Unit) {
    val app=appState.current
    val p=palette.current
    val net=if (app.demo) remember { demoNetwork() } else app.network
    app.revision
    val on=app.demo || app.prefs.getBoolean("network",app.limited)
    var confirming by remember { mutableStateOf(false) }
    if (confirming) UnpairDialog { confirming=false }
    Column(Modifier.fillMaxSize().background(p.bg).imePadding().verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement=Arrangement.spacedBy(12.dp)) {
        Row(fill,verticalAlignment=Alignment.CenterVertically) {
            T("Devices",32,p.ink,600,Modifier.weight(1f),ls=-0.035f)
            if (app.limited) Chip("Unpair") { confirming=true } else Chip("Messages") { back() }
        }
        if (app.limited) {
            T("Messages only · "+app.prefs.getString("name","Host"),16,p.ink,600)
            T("Only devices linked by the host appear here. No readings, files or controls.",14,p.dim)
        }
        Column(fill.panel(p.field,28).padding(20.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
            T(if (app.demo) "Demo network" else if (net.me!=null) "Connected" else "Device network",22,p.fink,600)
            T(net.me?.let { "This phone · "+it.id.take(4)+"   /   "+net.peers.size+" online" }
                ?: "Exchange messages and links with devices the host has linked to you.",15,p.fink)
        }
        if (!app.demo) Chip(if (on) "Leave network" else "Join network",on) {
            app.toggle("network",!on)
            if (app.limited) app.reconcile() else net.open(!on)
        }
        if (on && !app.feed.online) {
            T(if (app.feed.removed) "Removed by host. Unpair to enroll again." else app.connectionStatus().hint,15,p.dim)
            if (!app.feed.removed) Chip("Retry") { app.retryNow() }
        }
        if (on && net.me!=null) {
            if (net.peers.isEmpty()) T("Ask the host to link your devices, then join on both.",15,p.dim)
            else T("Send to",15,p.dim,600)
            FlowRow(fill,horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                net.peers.forEach { peer ->
                    Chip(peer.label,peer==net.selected) { if (peer!=net.selected) net.choose(peer) }
                }
            }
            net.selected?.let { peer ->
                Field(net.draft,{ if (!net.pending) net.draft=it },"Message or link",lines=4)
                if (!app.demo && net.draft.isNotBlank()) Chip("Send to "+peer.name,true) { net.post() }
            }
        }
        if (on && net.status.isNotBlank()) T(net.status,15,p.dim)
        T("Messages clear when you disconnect. Touch and hold to copy.",14,p.dim)
        net.notes.forEach { (label,text) ->
            Column(fill.panel(p.card,24).padding(16.dp),verticalArrangement=Arrangement.spacedBy(6.dp)) {
                T(label,14,p.dim,600)
                SelectionContainer { T(text,16) }
            }
        }
    }
}
