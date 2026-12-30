package dev.tandem.app

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*

/** Home as it is laid out now, and the last few versions of it. Every change is saved at once. */
class Board(private val app: Tandem) {
    var layout by mutableStateOf(load())
        private set
    private val past = mutableStateListOf<Layout>()
    val canUndo get() = past.isNotEmpty()
    private fun load(): Layout {
        val look = app.look
        readLayout(look.getString("home",null))?.let { return it }
        val old = oldLayout(look.getString("grid",null),look.getString("layout",null),look.getInt("mode",0)) ?: return firstLayout
        write(old)
        // Only once the new version reads back the same are the old ones let go.
        if (readLayout(look.getString("home",null))==old) look.edit().remove("grid").remove("layout").remove("mode").apply()
        return old
    }
    private fun write(l: Layout) = app.look.edit().putString("home",l.toString()).apply()
    fun set(next: Layout) {
        if (next==layout) return
        past.add(layout)
        if (past.size>10) past.removeAt(0)
        layout = next
        write(next)
    }
    fun undo() {
        layout = past.removeLastOrNull() ?: return
        write(layout)
    }
    /** The widget that was just added. Home brings it into view and selects it. */
    var added by mutableIntStateOf(-1)
    /** Undo is for the edits just made, not for those of last week. */
    fun done() = past.clear()
}

/** Every widget as it would really look, with one button each. What is on Home already cannot be added again. */
@Composable internal fun Gallery(feed: Feed,close: ()->Unit) {
    val app = appState.current
    val p = palette.current
    val board = app.board
    val layout = board.layout
    Column(Modifier.fillMaxSize().background(p.bg).pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent() } }
        .verticalScroll(rememberScrollState()).padding(start=16.dp,end=16.dp,bottom=28.dp)) {
        Row(fill.padding(top=18.dp,bottom=4.dp),verticalAlignment=Alignment.CenterVertically) {
            T("Widgets",34,p.ink,600,Modifier.weight(1f),ls=-0.035f)
            Chip("Done") { close() }
        }
        T("One of each. Add one and it is ready to move.",15,p.dim)
        for ((title,ids) in listOf("Readings" to (0..5).toList(),"Activity" to listOf(6,7),"Shortcuts" to listOf(8,9,10))) {
            Section(title)
            val wide = title=="Activity"
            for (row in ids.chunked(if (wide) 1 else 2)) Row(fill.padding(bottom=16.dp),Arrangement.spacedBy(10.dp)) {
                for (id in row) Column(Modifier.weight(1f)) {
                    val shown = id==layout.display
                    val added = layout.tiles.any { it.id==id }
                    val (w,h) = sizes(id).first()
                    Box(fill.height(148.dp).clearAndSetSemantics { }) {
                        TileFace(Tile(id,0,0,w,h),feed)
                        // The preview is for looking at. Its buttons are not live here.
                        Box(Modifier.matchParentSize().pointerInput(Unit) { awaitPointerEventScope { while (true) awaitPointerEvent().changes.forEach { it.consume() } } })
                    }
                    T(widgets.first { it.first==id }.second,14,p.dim,m=Modifier.padding(start=4.dp,top=8.dp,bottom=8.dp),lines=1)
                    if (shown) T("On the big display",14,p.ink,500,Modifier.height(48.dp).padding(start=4.dp).wrapContentHeight(),1)
                    else Chip(if (added) "Remove" else "Add",!added) {
                        app.buzz(10)
                        board.set(if (added) layout.remove(id) else layout.add(id))
                        if (!added) { board.added = id; close() }
                    }
                }
                if (!wide && row.size==1) Spacer(Modifier.weight(1f))
            }
        }
    }
}
/** A size as it stands on the grid of Home. */
@Composable private fun SizeMark(w: Int,h: Int,ink: Color) = Canvas(Modifier.size(22.dp)) {
    val cell = size.width/COLUMNS
    for (y in 0 until TALLEST) for (x in 0 until COLUMNS)
        drawCircle(ink,cell*(if (x<w && y<h) 0.42f else 0.16f),Offset((x+0.5f)*cell,(y+0.5f)*cell),if (x<w && y<h) 1f else 0.45f)
}
/** While editing: what can be done with the widget that is selected, and with Home as a whole. */
@Composable internal fun EditBar(chosen: Int,gallery: ()->Unit,m: Modifier) {
    val app = appState.current
    val p = palette.current
    val board = app.board
    val picked = board.layout.tiles.firstOrNull { it.id==chosen }
    Column(m.fillMaxWidth().panel(p.ink,30).padding(6.dp),Arrangement.spacedBy(4.dp)) {
        @Composable fun option(name: String,on: Boolean=false,enabled: Boolean=true,act: ()->Unit) =
            Box(Modifier.height(44.dp).panel(if (on) p.field else p.ink,22).clickable(enabled=enabled) { app.buzz(8); act() }
                .semantics { selected = on }.padding(horizontal=13.dp),Alignment.Center) {
                T(name,14,if (on) p.fink else p.bg.copy(alpha=if (enabled) 1f else 0.4f),600,lines=1)
            }
        if (picked==null) T("Hold a widget to move it. Tap to resize.",14,p.bg,500,Modifier.padding(horizontal=13.dp,vertical=10.dp))
        else Row(fill,verticalAlignment=Alignment.CenterVertically) { Row(Modifier.weight(1f).horizontalScroll(rememberScrollState())) {
            for ((w,h) in sizes(picked.id).sortedBy { (w,h) -> w*h*10+w }) {
                val on = picked.w==w && picked.h==h
                Box(Modifier.size(48.dp,44.dp).panel(if (on) p.field else p.ink,22).clickable(onClickLabel="Resize") {
                    app.buzz(8)
                    board.set(board.layout.copy(tiles=tidy(arrange(board.layout.tiles,resized(picked,corner(picked),w,h)))))
                }.semantics { selected = on; contentDescription = "$w wide, $h high" },Alignment.Center) { SizeMark(w,h,if (on) p.fink else p.bg) }
            }
        }
            option("Undo",enabled=board.canUndo) { board.undo() }
        }
        if (picked!=null && picked.id<6) Row(Modifier.horizontalScroll(rememberScrollState())) {
            tileStyles.forEachIndexed { i,name -> option(name,picked.style==i) {
                board.set(board.layout.copy(tiles=board.layout.tiles.map { if (it.id==picked.id) it.copy(style=i) else it }))
            } }
            option("Big display") { board.set(board.layout.show(picked.id)) }
        }
        // With a widget selected the bar is about that one, and stays low enough to see it.
        if (picked==null) Row(fill,verticalAlignment=Alignment.CenterVertically) {
            option("Add widgets",true) { gallery() }
            Spacer(Modifier.weight(1f))
            option("Undo",enabled=board.canUndo) { board.undo() }
            option("Reset",enabled=board.layout!=firstLayout) { board.set(firstLayout); app.say("Home is back to how it came. Undo brings yours back.") }
        }
    }
}
/** A widget that does something: a mark, a name, and a word on what a tap does. */
@Composable internal fun ActionTile(t: Tile,feed: Feed) {
    val app = appState.current
    val p = palette.current
    val activity = androidx.activity.compose.LocalActivity.current as? MainActivity
    val busy = t.id==8 && app.link.files.rows.any { !it.over }
    val note = when (t.id) {
        8 -> if (busy) "Sending or receiving" else if (feed.online) "Send or receive" else "Laptop offline"
        9 -> if (!feed.online) "Laptop offline" else "Send to laptop"
        else -> if (!feed.online) "Laptop offline" else if (feed.can.str("lock")=="on" || app.demo) "Tap to lock" else "Not available"
    }
    val on = t.id==8 || feed.online
    val name = names[t.id]
    val m = Modifier.fillMaxSize().panel(p.card,if (t.h==1) 26 else 30)
    if (t.w==1) Box(m,Alignment.Center) { IconAt(9+t.id-8,p.ink.copy(alpha=if (on) 1f else 0.45f),26) }
    else if (t.h==1) Row(m.padding(horizontal=16.dp),Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
        IconAt(9+t.id-8,p.ink.copy(alpha=if (on) 1f else 0.45f),24)
        Column { T(name,15,p.ink,600,lines=1,h=1.25f); if (t.w>2) T(note,13,p.dim,lines=1,h=1.25f) }
    } else Column(m.padding(18.dp),Arrangement.SpaceBetween) {
        IconAt(9+t.id-8,p.ink.copy(alpha=if (on) 1f else 0.45f),34)
        Column { T(name,17,p.ink,600,lines=1,h=1.25f,ls=-0.02f); T(note,14,p.dim,lines=1,h=1.3f) }
    }
}
fun act(id: Int,app: Tandem,activity: MainActivity?) {
    when (id) {
        8 -> activity?.files = true
        9 -> if (app.demo) app.say("The demo has no laptop to send to") else app.link.files.shareClipboard()
        10 -> if (app.demo) app.say("The demo has no laptop to lock") else if (!app.feed.online) app.say("Laptop offline")
            else if (app.feed.can.str("lock")!="on") app.say("Your laptop doesn’t allow that") else app.link.tell("lock","Laptop locked")
    }
}
