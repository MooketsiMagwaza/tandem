package dev.tandem.app

import android.content.Intent
import kotlinx.coroutines.launch
import androidx.compose.foundation.text.selection.SelectionContainer
import android.net.Uri
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.unit.*

data class Transfer(val id: String,val name: String,val size: Long?,val sent: Long,val incoming: Boolean,
                    /** active, done, failed or cancelled */
                    val state: String = "active",val speed: Long? = null,val uri: Uri? = null) {
    val over get() = state!="active"
}
data class Pick(val uri: Uri,val name: String,val size: Long?)
/** Bytes a second over the last few updates: steady, but it still follows the network. */
class Meter {
    private val points = ArrayDeque<Pair<Long,Long>>()
    fun at(sent: Long,now: Long): Long? {
        if (points.isNotEmpty() && sent<points.last().second) points.clear()
        points.addLast(now to sent)
        while (points.size>2 && now-points.first().first>4000) points.removeFirst()
        val (t,b) = points.first()
        return if (now-t<250) null else (sent-b)*1000/(now-t)
    }
}
fun sized(n: Long?): String = when {
    n==null -> "—"
    n<1000 -> "$n B"
    n<1000000 -> "${n/1000} KB"
    n<10000000 -> (n/1e6).one()+" MB"
    n<1000000000 -> "${n/1000000} MB"
    else -> (n/1e9).one()+" GB"
}
fun Transfer.note(): String {
    val from = if (incoming) "From laptop" else "To laptop"
    if (state=="done") return "$from, ${sized(size)}"
    if (state=="failed") return "It didn’t arrive"
    if (state=="cancelled") return "Cancelled"
    if (sent==0L) return "$from, starting"
    val left = speed?.takeIf { it>0 && size!=null }?.let { (size!!-sent)/it }
    return listOfNotNull(from,size?.takeIf { it>0 }?.let { "${sent*100/it}% of ${sized(it)}" },speed?.takeIf { it>0 }?.let { sized(it)+"/s" },
        left?.takeIf { it>3 }?.let { if (it<90) "$it s left" else "${(it+59)/60} min left" }).joinToString(", ")
}

/** Choose things, see who gets them, send, and watch each one arrive. */
@Composable internal fun FilesScreen(close: ()->Unit) {
    val app = appState.current
    val p = palette.current
    val activity = androidx.activity.compose.LocalActivity.current as? MainActivity
    var devices by remember { mutableStateOf(false) }
    val files = app.link.files
    var attach by remember { mutableStateOf(false) }
    var checklist by remember { mutableStateOf(false) }
    var sending by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    val scroll = rememberLazyListState()
    LaunchedEffect(files.messages.size,files.messages.lastOrNull()) {
        if (files.messages.isNotEmpty()) scroll.scrollToItem(scroll.layoutInfo.totalItemsCount.coerceAtLeast(1)-1)
    }
    var words by remember(app.host) { mutableStateOf("") }
    app.revision
    val ready = app.feed.online && (app.demo || app.link.on("files"))
    if (devices) {
        androidx.activity.compose.BackHandler { devices=false }
        NetworkPanel { devices=false }
        return
    }
    fun launchPhoneApp(intent: Intent) {
        if (app.demo) return app.say("Available outside the demo")
        runCatching { requireNotNull(activity).startActivity(intent) }.onFailure { app.say("No app available") }
    }
    Column(Modifier.fillMaxSize().background(p.bg).imePadding()) {
    Row(fill.padding(start=16.dp,end=16.dp,top=12.dp),verticalAlignment=Alignment.CenterVertically) {
        T("Messages",30,p.ink,600,Modifier.weight(1f),ls=-0.035f)
        Chip("Done") { close() }
    }
    Row(fill.horizontalScroll(rememberScrollState()).padding(horizontal=16.dp,vertical=10.dp),horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        Chip("Devices") { devices=true }
        Chip("SMS") { launchPhoneApp(Intent.makeMainSelectorActivity(Intent.ACTION_MAIN,Intent.CATEGORY_APP_MESSAGING)) }
        Chip("Calls") { launchPhoneApp(Intent(Intent.ACTION_DIAL)) }
    }
    LazyColumn(Modifier.weight(1f).fillMaxWidth(),state=scroll,contentPadding=PaddingValues(start=16.dp,end=16.dp,bottom=28.dp),
        verticalArrangement=Arrangement.spacedBy(8.dp)) {
        item {
            Row(fill.panel(if (ready) p.field else p.card,32).padding(horizontal=18.dp,vertical=16.dp),Arrangement.spacedBy(16.dp),Alignment.CenterVertically) {
                val ink = if (ready) p.fink else p.ink
                Orb(64,if (files.rows.any { !it.over }) "working" else "breathing",ink)
                Column {
                    T(app.feed.laptop.str("name") ?: app.prefs.getString("name",null) ?: "Your laptop",22,ink,600,lines=1,ls=-0.02f)
                    T(if (ready) "Ready" else if (!app.feed.online) "Offline" else "File sharing is off in Look",15,ink)
                }
            }
        }
        items(files.queue.toList(),{ "q"+it.uri }) { q ->
            Row(fill.animateItem().panel(p.card,22).padding(start=18.dp,end=6.dp).height(60.dp),verticalAlignment=Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) { T(q.name,15,p.ink,500,lines=1); T(sized(q.size),13,p.dim,lines=1) }
                Box(Modifier.size(48.dp).clickable(onClickLabel="Leave out") { files.queue.remove(q) },Alignment.Center) { IconAt(7,p.dim,18) }
            }
        }
        if (files.queue.isNotEmpty()) item {
            val known = files.queue.sumOf { it.size ?: 0 }
            Box(fill.height(56.dp).panel(if (ready) p.field else p.chip,28).clickable(enabled=ready) { app.buzz(12); files.sendAll() },Alignment.Center) {
                T("Send ${files.queue.size} ${if (files.queue.size==1) "file" else "files"}, ${sized(known)}",16,if (ready) p.fink else p.dim,600)
            }
        }
        items(files.rows.toList(),{ it.id }) { t -> Moving(t,files,Modifier.animateItem()) }
        if (files.rows.isEmpty() && files.messages.isEmpty()) item {
            T("Send a message to your laptop. Tap + for photos, files or a checklist.",15,p.dim,400,Modifier.padding(12.dp))
        }
        items(files.messages.toList()) { msg ->
            Row(fill,horizontalArrangement=if (msg.mine) Arrangement.End else Arrangement.Start) {
                Column(Modifier.fillMaxWidth(0.87f).panel(if (msg.mine) p.field else p.card,22).padding(16.dp)) {
                    val ink = if (msg.mine) p.fink else p.ink
                    T(if (msg.mine) "You" else "Laptop",13,ink,600)
                    if (msg.text.startsWith("☐ ") || msg.text.startsWith("☑ ")) {
                        for (line in msg.text.lines()) {
                            if (line.startsWith("☐ ") || line.startsWith("☑ ")) {
                                var checked by remember(msg,line) { mutableStateOf(line.startsWith("☑ ")) }
                                T((if (checked) "☑ " else "☐ ")+line.drop(2),16,ink,400,
                                    fill.clickable { checked = !checked }.padding(vertical=6.dp))
                            } else T(line,16,ink)
                        }
                    } else SelectionContainer { T(msg.text,16,ink,lines=Int.MAX_VALUE) }
                }
            }
        }
    }
    Column(fill.padding(horizontal=14.dp,vertical=8.dp),Arrangement.spacedBy(8.dp)) {
        if (attach) Row(fill.horizontalScroll(rememberScrollState()),Arrangement.spacedBy(6.dp)) {
            Chip("Photos") { attach=false; activity?.pickPhotos() }
            Chip("Files") { attach=false; activity?.pickFiles() }
            Chip("Clipboard") { attach=false; files.shareClipboard() }
            Chip("Checklist") { attach=false; checklist = !checklist }
        }
        if (checklist) T("One task per line. Tap to return to text.",14,p.dim,400,Modifier.clickable { checklist=false })
        Row(fill,Arrangement.spacedBy(8.dp),Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).panel(p.chip,24).clickable(onClickLabel="Attachments") { attach = !attach },Alignment.Center) {
                T(if (attach) "×" else "+",25,p.ink,500)
            }
            Field(words,{ if (!sending && it.length<=16000) words=it },if (checklist) "One task per line" else "Message",Modifier.weight(1f),lines=5)
            val canSend = ready && words.isNotBlank() && !sending
            Chip(if (sending) "Sending" else "Send",canSend) {
                if (canSend) {
                    val text = if (checklist) words.lines().filter { it.isNotBlank() }.joinToString("\n") { "☐ "+it.trim() } else words
                    sending = true
                    scope.launch {
                        try {
                            if (files.sendMessage(text)) { words=""; checklist=false; attach=false }
                        } finally { sending=false }
                    }
                }
            }
        }
        T("Messages clear when you disconnect.",12,p.dim)
    }
    }
}
@Composable private fun Moving(t: Transfer,files: Files,m: Modifier) {
    val app = appState.current
    val p = palette.current
    Column(m.fillMaxWidth().panel(p.card,24).clickable(enabled=t.uri!=null,onClickLabel="Open") {
        // Opened only when tapped, by whichever app the owner chooses.
        val view = Intent(Intent.ACTION_VIEW).setDataAndType(t.uri,app.contentResolver.getType(t.uri!!)).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
        runCatching { app.startActivity(view) }.onFailure { app.say("No app opens this. It’s in Download/Tandem.") }
    }.padding(start=18.dp,end=8.dp,top=10.dp,bottom=10.dp)) {
        Row(verticalAlignment=Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { T(t.name,15,p.ink,500,lines=1); T(t.note(),13,p.dim,lines=2) }
            Spacer(Modifier.width(8.dp))
            Chip(if (t.over) "Clear" else "Cancel") { if (t.over) files.clear(t.id) else files.stop(t.id) }
        }
        if (!t.over) Canvas(fill.padding(top=8.dp,end=10.dp).height(8.dp)) {
            val n = (size.width/8.dp.toPx()).toInt()
            val part = if ((t.size ?: 0)>0) t.sent.toFloat()/t.size!! else 0f
            for (i in 0 until n) {
                val on = (part*n-i).coerceIn(0f,1f)
                drawCircle(if (on>0) p.acc else p.chip,3.dp.toPx()*(0.6f+0.4f*on),Offset((i+0.5f)*size.width/n,size.height/2))
            }
        }
    }
}
