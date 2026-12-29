package dev.tandem.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.*

/** Everything but fenced blocks, which get a box of their own. */
fun rich(text: String,p: Palette) = buildAnnotatedString {
    for ((kind,s) in pieces(text)) when (kind) {
        '#' -> append("\n$s\n")
        '`' -> withStyle(SpanStyle(fontFamily=FontFamily.Monospace,fontWeight=FontWeight(500),background=p.chip)) { append(s) }
        '*' -> withStyle(SpanStyle(fontWeight=FontWeight(700))) { append(s) }
        else -> append(s)
    }
}
private fun why(a: Obj,sharing: String) = when {
    sharing!="reply" -> "Read only. To reply from here, open Tandem on your laptop: Look, Agents, Read and reply."
    a.str("reach")!=null -> null
    a.str("state")=="needs" -> "It is waiting for an answer in its own window."
    else -> "Read only. This one runs in a plain terminal window. Start Claude from the phone’s Terminal, or inside tmux, to reply from here."
}

/** One agent's conversation, followed live, with a place to write to it. */
@Composable fun Conversation(a: Obj,back: ()->Unit) {
    val app = appState.current
    val p = palette.current
    val id = a.str("id") ?: return
    val talk = app.feed.talk?.takeIf { it.id==id }
    val list = rememberLazyListState()
    val lines = talk?.items.orEmpty()
    val sending = app.sending?.takeIf { it.agent==id && it.problem==null }
    // Newest first, because the list is drawn from the bottom.
    LaunchedEffect(lines.size,sending) {
        if (list.firstVisibleItemIndex<=2) if (p.speed==0.0) list.scrollToItem(0) else list.animateScrollToItem(0)
    }
    Column(Modifier.fillMaxSize()) {
        Row(fill.padding(horizontal=14.dp,vertical=12.dp),Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).panel(p.ink,24).clickable(onClickLabel="Back",onClick=back),Alignment.Center) { IconAt(6,p.bg) }
            Orb(52,a.orb(),p.acc)
            Column(Modifier.weight(1f)) {
                T(a.str("title") ?: "—",17,w=600,lines=1,h=1.25f)
                T(a.obj("command").str("text")?.let { "Running $it" } ?: a.str("activity") ?: label(a.str("state")),14,p.dim,lines=1)
            }
        }
        Box(Modifier.weight(1f)) {
            if (lines.isEmpty() && sending==null) Box(Modifier.fillMaxSize(),Alignment.Center) {
                T(if (!app.feed.online) "Laptop offline" else if (talk?.gone==true) "This session has no conversation Tandem can read yet. It appears after the first message." else if (talk?.items==null) "Opening the conversation" else "Nothing said yet",15,p.dim,m=Modifier.padding(horizontal=32.dp),center=true)
            }
            LazyColumn(Modifier.fillMaxSize(),list,PaddingValues(horizontal=16.dp,vertical=12.dp),true,
                Arrangement.spacedBy(10.dp,Alignment.Bottom)) {
                if (sending!=null) item("sending") { Box(Modifier.animateItem().alpha(0.6f)) { Line("you",sending.text,null) } }
                items(lines.size,{ lines.size-it }) { i ->
                    val l = lines[lines.lastIndex-i]
                    Box(Modifier.animateItem()) { Line(l.str("who"),l.str("text").orEmpty(),l.str("note")) }
                }
                if (talk?.more==true) item("more") {
                    T("Earlier messages stay on the laptop",14,p.dim,m=fill.padding(vertical=8.dp),center=true)
                }
            }
        }
        val closed = why(a,app.feed.sharing)
        if (closed!=null) T(closed,14,p.dim,m=fill.padding(start=20.dp,end=20.dp,top=8.dp,bottom=18.dp))
        else Write(id)
    }
}
@Composable private fun Write(id: String) {
    val app = appState.current
    val p = palette.current
    val problem = app.sending?.takeIf { it.agent==id }?.problem
    var words by remember(id) { mutableStateOf(app.drafts[id].orEmpty()) }
    LaunchedEffect(words) { app.drafts[id] = words }
    // Give the words back, unless something new was typed meanwhile.
    LaunchedEffect(problem) { if (problem!=null && words.isEmpty()) words = app.sending?.text.orEmpty() }
    var speaking by remember { mutableStateOf(false) }
    if (speaking) Dictate({ speaking=false },{ words = joined(words,it).take(8000); speaking = false })
    val ready = words.isNotBlank() && (app.sending==null || problem!=null) && app.feed.online
    fun go() {
        if (!ready) return
        if (words.trim().equals("/voice",ignoreCase=true)) {
            words = ""
            speaking = true
            return
        }
        app.buzz(10)
        app.tell(id,words)
        words = ""
    }
    Column(fill.padding(start=12.dp,end=12.dp,top=6.dp,bottom=12.dp)) {
        if (problem!=null) T(problem,14,p.acc,600,Modifier.padding(start=20.dp,bottom=6.dp))
        Row(fill,Arrangement.spacedBy(8.dp),Alignment.Bottom) {
            Field(words,{ if (it.length<=8000) words = it },"Message",Modifier.weight(1f),lines=5,
                keys=KeyboardOptions(KeyboardCapitalization.Sentences))
            Box(Modifier.size(56.dp).panel(p.chip,28).clickable(onClickLabel="Speak") { speaking = true },Alignment.Center) { IconAt(12,p.ink) }
            Box(Modifier.height(56.dp).panel(if (ready) p.field else p.chip,28).clickable(ready,"Send") { go() }.padding(horizontal=20.dp),
                Alignment.Center) { T("Send",16,if (ready) p.fink else p.dim,600) }
        }
    }
}
@Composable private fun Line(who: String?,text: String,note: String?) {
    val p = palette.current
    when (who) {
        "you" -> Box(fill.padding(start=48.dp),Alignment.CenterEnd) {
            T(rich(text,p),16,p.fink,m=Modifier.clip(RoundedCornerShape(24.dp,24.dp,8.dp,24.dp)).background(p.field)
                .padding(horizontal=16.dp,vertical=11.dp))
        }
        "tool" -> Row(fill.padding(start=4.dp),Arrangement.spacedBy(8.dp),Alignment.CenterVertically) {
            Box(Modifier.size(7.dp).panel(p.acc,4))
            T(text,14,p.dim,lines=1)
            if (note!=null) Mono(note,p.ink,Modifier.weight(1f,false).panel(p.chip,9).padding(horizontal=8.dp,vertical=3.dp),1)
        }
        else -> Column(Modifier.padding(end=20.dp).clip(RoundedCornerShape(24.dp,24.dp,24.dp,8.dp)).background(p.card)
            .padding(horizontal=16.dp,vertical=12.dp),Arrangement.spacedBy(10.dp)) {
            val parts = text.split(Regex("(?m)^```.*$"))
            parts.forEachIndexed { i,s ->
                if (i%2==1) Mono(s.trim('\n'),p.ink,fill.panel(p.bg,14).horizontalScroll(rememberScrollState()).padding(12.dp))
                else if (s.isNotBlank()) T(rich(s.trim(),p))
            }
        }
    }
}
