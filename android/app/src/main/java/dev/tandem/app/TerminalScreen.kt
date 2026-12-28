package dev.tandem.app

import android.content.ClipboardManager
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.graphics.*
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.unit.*
import kotlinx.coroutines.launch
import kotlinx.serialization.json.put
import org.connectbot.terminal.*

/** Black, red, green, yellow, blue, magenta, cyan, white, then the bright ones. */
fun ansi(light: Boolean) = (if (light) listOf(0xff16120f,0xffb3261e,0xff2e6b1f,0xff7a5600,0xff2438c9,0xff8e2470,0xff0f6670,0xff6b625a,
    0xff4d453e,0xffd13a30,0xff3b8227,0xff936a00,0xff3b50ea,0xffab3a8a,0xff1b7d88,0xff16120f)
else listOf(0xff3a342f,0xffff6a5c,0xffa8d65c,0xfff0c14b,0xff8c9dff,0xffff9fc8,0xff6fd6d2,0xffd9d1c7,
    0xff7d746b,0xffff8f84,0xffc9f03a,0xffffd97a,0xffb3beff,0xffffc0db,0xff9be9e5,0xfff5efe7)).map { it.toInt() }.toIntArray()

@Composable fun TerminalScreen(back: ()->Unit) {
    val app = appState.current
    val p = palette.current
    val link = app.terminal
    val activity = requireNotNull(androidx.activity.compose.LocalActivity.current as? MainActivity)
    val state = if (app.demo) "on" else app.feed.terminal.str("state") ?: "off"
    val phase = link.phase
    val closed = phase==TerminalLink.Phase.Closed
    // Back to the same place after leaving the app or losing the line. It still takes a finger.
    LaunchedEffect(state,app.feed.online,app.visible,closed) {
        if (state=="on" && app.feed.online && app.visible && closed && link.unfinished) link.open(activity)
    }
    LaunchedEffect(state,app.feed.online,app.visible,closed) {
        while (!app.demo && state=="on" && app.feed.online && app.visible && closed) {
            app.send(frame("terminal_sessions"))
            kotlinx.coroutines.delay(5000)
        }
    }
    Column(Modifier.fillMaxSize().background(p.bg)) {
        Row(fill.padding(horizontal=14.dp,vertical=12.dp),Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).panel(p.ink,24).clickable(onClickLabel="Back",onClick=back),Alignment.Center) { IconAt(6,p.bg) }
            Column(Modifier.weight(1f)) {
                val open = app.feed.sessions.list("sessions")?.firstOrNull { it.str("id")==link.ask.session }
                T(if (app.demo) "Demo terminal" else if (closed) app.feed.laptop.str("name") ?: "Terminal"
                    else sessionName(open.str("kind") ?: link.ask.start)+((open.str("folder") ?: link.ask.folder)?.let { " · "+placeName(it) } ?: ""),17,w=600,lines=1,h=1.25f)
                T(when (phase) {
                    TerminalLink.Phase.Open -> if (app.demo) "Runs nothing" else if (link.persistent) "Keeps running if you leave" else "Ends when you leave"
                    TerminalLink.Phase.Closed -> "Terminals"
                    else -> "Opening…"
                },14,p.dim,lines=1)
            }
            if (phase==TerminalLink.Phase.Open) Chip(if (link.persistent || app.demo) "Sessions" else "Close") { link.stop(null) }
        }
        val emulator = link.emulator
        if (emulator!=null && phase!=TerminalLink.Phase.Closed) Box(Modifier.weight(1f)) {
            Shell(emulator,link)
            if (phase!=TerminalLink.Phase.Open) Box(Modifier.fillMaxSize().background(p.bg),Alignment.Center) { Orb(140,"shaping",p.acc) }
        } else if (state=="on" && app.feed.online && (app.demo || app.feed.sessions!=null)) Sessions(Modifier.weight(1f),activity)
        else Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=24.dp),
            Arrangement.Center,Alignment.CenterHorizontally) {
            Orb(140,if (state=="asking") "listening" else "breathing",p.acc)
            Space(18)
            when {
                !app.feed.online -> T("Laptop offline",22,w=600,center=true)
                state=="off" -> {
                    T("Use your laptop’s terminal from here",24,w=600,center=true,h=1.2f,ls=-0.02f)
                    Space(8)
                    T("Whoever opens it can do anything you can do on your laptop. So your laptop has to allow this phone once, and every opening takes your fingerprint.",15,p.dim,center=true)
                    Space(20)
                    Chip("Ask my laptop",true) { app.buzz(10); link.ask() }
                }
                state=="asking" -> {
                    T("Allow it on your laptop",24,w=600,center=true,ls=-0.02f)
                    Space(8)
                    T("Open Tandem there: Look, then Phone. Allow the terminal only if it shows this same code.",15,p.dim,center=true)
                    Space(18)
                    T(app.feed.terminal.str("check") ?: "—",26,p.ink,700,Modifier.panel(p.card,24).padding(horizontal=22.dp,vertical=16.dp),1,font=FontFamily.Monospace)
                }
                else -> {
                    T(link.ended?.let(::ending) ?: "Ready when you are",22,w=600,center=true,h=1.25f)
                    Space(20)
                    Chip("Open terminal",true) { app.buzz(10); link.open(activity,Ask()) }
                }
            }
            Space(40)
        }
    }
}
private fun placeName(folder: String?) = if (folder==null || folder=="~") "Home" else folder.substringAfterLast('/')
@Composable private fun ToolSign(kind: String?,w: Int) {
    if (kind=="claude" || kind=="codex") Mark(kind,w) else Box(Modifier.height(w.dp),Alignment.Center) { T(">_",15,palette.current.acc,700,font=FontFamily.Monospace,h=1.2f) }
}
/** Everything still running on the laptop, and a way to start more. */
@Composable internal fun Sessions(m: Modifier,activity: MainActivity) {
    val app = appState.current
    val p = palette.current
    val link = app.terminal
    val now = clock.current
    val given = if (app.demo) demoSessions else app.feed.sessions
    val all = given.list("sessions").orEmpty()
    val folders = (given?.get("folders") as? kotlinx.serialization.json.JsonArray).orEmpty().mapNotNull { (it as? kotlinx.serialization.json.JsonPrimitive)?.content }
    var at by remember { mutableStateOf(app.look.getString("folder","~") ?: "~") }
    var ending by remember { mutableStateOf<Obj?>(null) }
    val here = at.takeIf { it in folders } ?: "~"
    fun open(ask: Ask) { app.buzz(10); link.open(activity,ask) }
    Column(m.fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=16.dp)) {
        link.ended?.let { T(ending(it),14,p.dim,m=Modifier.padding(horizontal=4.dp,vertical=6.dp)) }
        T(if (all.isEmpty()) "Nothing is running" else "Still running",22,w=600,m=Modifier.padding(start=4.dp,top=8.dp,bottom=4.dp),ls=-0.02f)
        T("Sessions keep going on your laptop when you close the app.",14,p.dim,m=Modifier.padding(start=4.dp,bottom=14.dp))
        for (s in all) {
            // The shell stays after its tool has ended, so what is in front tells whether it is still at work.
            val left = s.str("kind")!="shell" && s.str("running") in setOf("sh","bash","zsh","fish","dash")
            Row(fill.padding(bottom=8.dp).panel(p.card,24).clickable(onClickLabel="Open") { open(Ask(session=s.str("id"))) }.padding(start=16.dp,top=12.dp,bottom=12.dp,end=6.dp),
                Arrangement.spacedBy(14.dp),Alignment.CenterVertically) {
                Box(Modifier.size(44.dp).panel(p.chip,22),Alignment.Center) { ToolSign(s.str("kind"),22) }
                Column(Modifier.weight(1f)) {
                    T(sessionName(s.str("kind"))+" · "+placeName(s.str("folder")),17,w=600,lines=1,h=1.3f)
                    T(if (left) "Ended, shell still open" else if (s.flag("open")==true) "On screen somewhere" else if (app.demo) "Used just now" else s.long("used")?.let { "Used "+ago(now-it) } ?: "—",14,p.dim,lines=1)
                }
                Box(Modifier.size(48.dp).clickable(onClickLabel="End this session") { ending = s },Alignment.Center) { IconAt(7,p.dim,16) }
            }
        }
        T("Start",22,w=600,m=Modifier.padding(start=4.dp,top=16.dp,bottom=10.dp),ls=-0.02f)
        if (folders.size>1) Row(fill.horizontalScroll(rememberScrollState()).padding(bottom=12.dp),Arrangement.spacedBy(8.dp)) {
            for (f in folders) Chip(placeName(f),f==here) { at = f; app.look.edit().putString("folder",f).apply() }
        }
        Row(fill,Arrangement.spacedBy(8.dp)) {
            for (kind in listOf("claude","codex","shell")) {
                // Only when the laptop has said that the tool is missing. Not knowing yet is no reason to hide it.
                if (app.feed.tools.obj(kind).flag("installed")==false) continue
                Column(Modifier.weight(1f).panel(p.card,24).clickable(onClickLabel="Start") { open(Ask(start=kind,folder=here)) }.padding(16.dp)) {
                    ToolSign(kind,24)
                    Space(8)
                    T(sessionName(kind),15,w=600,lines=1)
                }
            }
        }
        Space(32)
    }
    ending?.let { s ->
        AlertDialog(onDismissRequest={ ending=null },containerColor=p.card,title={ T("End this session?",20,w=600) },
            text={ T("Whatever is still running in it stops. This cannot be undone.",15,p.dim) },
            confirmButton={ Chip("End it",true) {
                if (app.demo) app.say("This is a demo, so nothing ended") else if (!app.send(frame("terminal_close") { put("session",s.str("id")) })) app.say("Laptop offline")
                ending = null
            } },dismissButton={ Chip("Keep it") { ending=null } })
    }
}
/** What is safe to paste: line ends are all alike, so none slips past the question, and nothing invisible is left. */
internal fun pasted(raw: String) = raw.replace("\r\n","\n").replace('\r','\n').filter { it=='\n' || it=='\t' || !it.isISOControl() }.trimEnd('\n')
@Composable private fun Shell(emulator: TerminalEmulator,link: TerminalLink) {
    val app = appState.current
    val p = palette.current
    val focus = remember { FocusRequester() }
    val keyboard = LocalSoftwareKeyboardController.current
    var asking by remember { mutableStateOf<String?>(null) }
    var commands by remember { mutableStateOf(false) }
    var speaking by remember { mutableStateOf(false) }
    val scope = rememberCoroutineScope()
    LaunchedEffect(emulator,p.ground) { emulator.applyColorScheme(ansi(p.ground==2),p.ink.toArgb(),p.bg.toArgb()) }
    fun paste() {
        val text = pasted(app.sys<ClipboardManager>().primaryClip?.takeIf { it.itemCount>0 }?.getItemAt(0)?.coerceToText(app)?.toString().orEmpty())
        // More than one line can run several commands at once, so look first.
        if (text.isEmpty()) app.say("Nothing to paste") else if (text.length>16000) app.say("That is too much to paste here") else if ('\n' in text) asking = text else emulator.pasteText(text)
    }
    Column(Modifier.fillMaxSize()) {
        Terminal(emulator,Modifier.weight(1f).fillMaxWidth().padding(horizontal=8.dp),initialFontSize=12.sp,
            backgroundColor=p.bg,foregroundColor=p.ink,keyboardEnabled=true,focusRequester=focus,modifierManager=link.keys,
            onTerminalTap={ runCatching { focus.requestFocus() }; keyboard?.show() },onPasteRequest=::paste)
        Row(fill.background(p.card).horizontalScroll(rememberScrollState()).padding(horizontal=8.dp,vertical=6.dp),Arrangement.spacedBy(6.dp)) {
            fun key(code: Int) {
                app.buzz(5)
                emulator.dispatchKey(link.keys.mask,code)
                link.keys.clearTransients()
            }
            Box(Modifier.size(52.dp,44.dp).panel(p.field,14).clickable(onClickLabel="Speak") { speaking = true },Alignment.Center) { IconAt(12,p.fink,20) }
            Key("Enter") { key(VTermKey.ENTER) }
            Key("Esc") { key(VTermKey.ESCAPE) }
            Key("Tab") { key(VTermKey.TAB) }
            Key("Ctrl",link.keys.ctrl) { app.buzz(5); link.keys.tapCtrl(android.os.SystemClock.uptimeMillis()) }
            Key("Alt",link.keys.alt) { app.buzz(5); link.keys.tapAlt(android.os.SystemClock.uptimeMillis()) }
            Key("←") { key(VTermKey.LEFT) }
            Key("↓") { key(VTermKey.DOWN) }
            Key("↑") { key(VTermKey.UP) }
            Key("→") { key(VTermKey.RIGHT) }
            for (c in "|/~-") Key(c.toString()) {
                app.buzz(5)
                emulator.dispatchCharacter(link.keys.mask,c.code)
                link.keys.clearTransients()
            }
            Key("Paste") { paste() }
            Key("Saved") { commands = true }
        }
    }
    asking?.let { text ->
        AlertDialog(onDismissRequest={ asking=null },containerColor=p.card,title={ T("Paste ${text.trimEnd('\n').lines().size} lines?",20,w=600) },
            text={ Box(Modifier.heightIn(max=260.dp).verticalScroll(rememberScrollState())) { Mono(text,p.ink,fill.panel(p.bg,16).padding(14.dp)) } },
            confirmButton={ Chip("Paste",true) { emulator.pasteText(text); asking=null } },dismissButton={ Chip("Cancel") { asking=null } })
    }
    if (speaking) Dictate({ speaking=false },{ emulator.pasteText(pasted(it).replace('\n',' ')); speaking=false }) {
        speaking = false
        emulator.pasteText(pasted(it).replace('\n',' '))
        // Claude and Codex take an Enter that comes with pasted text as part of the text.
        scope.launch { kotlinx.coroutines.delay(200); emulator.dispatchKey(0,VTermKey.ENTER) }
    }
    if (commands) Saved({ commands=false }) {
        // Typed in, not run: Enter stays yours.
        emulator.pasteText(it)
        commands = false
    }
}
@Composable private fun Key(label: String,hold: StickyKeys.Hold=StickyKeys.Hold.Off,action: ()->Unit) {
    val p = palette.current
    val on = hold!=StickyKeys.Hold.Off
    Box(Modifier.height(44.dp).widthIn(min=46.dp).panel(if (on) p.field else p.chip,14)
        .then(if (hold==StickyKeys.Hold.Locked) Modifier.border(2.dp,p.ink,androidx.compose.foundation.shape.RoundedCornerShape(14.dp)) else Modifier)
        .clickable(onClick=action).padding(horizontal=12.dp),Alignment.Center) { T(label,15,if (on) p.fink else p.ink,600,lines=1) }
}
@Composable private fun Saved(close: ()->Unit,use: (String)->Unit) {
    val app = appState.current
    val p = palette.current
    var list by remember { mutableStateOf(app.look.getString("commands","").orEmpty().lines().filter { it.isNotBlank() }) }
    var fresh by remember { mutableStateOf("") }
    fun save(next: List<String>) {
        list = next
        app.look.edit().putString("commands",next.joinToString("\n")).apply()
    }
    AlertDialog(onDismissRequest=close,containerColor=p.card,title={ T("Saved commands",20,w=600) },text={
        Column(Modifier.heightIn(max=360.dp).verticalScroll(rememberScrollState()),Arrangement.spacedBy(8.dp)) {
            if (list.isEmpty()) T("Save what you type often. A tap puts it in the terminal, and you press Enter.",15,p.dim)
            for (c in list) Row(fill.panel(p.chip,16).clickable { use(c) }.padding(start=14.dp),verticalAlignment=Alignment.CenterVertically) {
                Mono(c,p.ink,Modifier.weight(1f),2)
                Box(Modifier.size(44.dp).clickable(onClickLabel="Remove") { save(list-c) },Alignment.Center) { IconAt(7,p.dim,16) }
            }
            Field(fresh,{ if (it.length<=500) fresh = it.replace("\n"," ") },"New command")
        }
    },confirmButton={ Chip("Save",fresh.isNotBlank()) { if (fresh.isNotBlank()) { save((list+fresh.trim()).distinct()); fresh = "" } } },
        dismissButton={ Chip("Close",action=close) })
}
