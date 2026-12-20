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
    // Opening starts by itself, once. After it ends, coming back takes a tap.
    var tried by remember { mutableStateOf(false) }
    LaunchedEffect(state,app.feed.online) {
        if (state=="on" && app.feed.online && !tried && link.phase==TerminalLink.Phase.Closed) {
            tried = true
            link.open(activity)
        }
    }
    Column(Modifier.fillMaxSize().background(p.bg)) {
        Row(fill.padding(horizontal=14.dp,vertical=12.dp),Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
            Box(Modifier.size(48.dp).panel(p.ink,24).clickable(onClickLabel="Back",onClick=back),Alignment.Center) { IconAt(6,p.bg) }
            Column(Modifier.weight(1f)) {
                T(if (app.demo) "Demo terminal" else app.feed.laptop.str("name") ?: "Terminal",17,w=600,lines=1,h=1.25f)
                T(when (phase) {
                    TerminalLink.Phase.Open -> if (app.demo) "Runs nothing" else if (link.persistent) "Keeps running if you leave" else "Ends when you leave"
                    TerminalLink.Phase.Closed -> "Closed"
                    else -> "Opening…"
                },14,p.dim,lines=1)
            }
            if (phase==TerminalLink.Phase.Open) Chip("Close") { link.stop(null); back() }
        }
        val emulator = link.emulator
        if (emulator!=null && phase!=TerminalLink.Phase.Closed) Box(Modifier.weight(1f)) {
            Shell(emulator,link)
            if (phase!=TerminalLink.Phase.Open) Box(Modifier.fillMaxSize().background(p.bg),Alignment.Center) { Orb(140,"shaping",p.acc) }
        } else Column(Modifier.weight(1f).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal=24.dp),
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
                    Chip("Open terminal",true) { app.buzz(10); link.open(activity) }
                }
            }
            Space(40)
        }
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
