package dev.tandem.app

import android.os.Build
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*
import kotlin.math.*

fun Obj?.caption(i: Int,laptop: Obj?): Pair<String,String> {
    val b = obj("battery")
    val state = b.str("state")
    val minutes = b.long("minutes")
    val mem = num("mem_total")
    val disk = num("disk_total")
    val cpu = num("cpu")
    val temp = num("temp")
    return when (i) {
        0 -> when (state) {
            "charging" -> "Plugged in" to (minutes?.let { "Charging, $it min to full" } ?: "Charging")
            "full" -> "Plugged in" to "Full"
            "discharging" -> "On battery" to (minutes?.let { "${it/60} h ${it%60} min left" } ?: "—")
            "idle" -> "Idle" to "—"
            else -> "Battery" to "—"
        }
        1 -> (when {
            cpu==null -> "CPU"
            cpu>70 -> "Working hard"
            cpu>35 -> "Busy"
            else -> "Taking it easy"
        }) to (laptop.long("threads")?.let { "$it threads" } ?: "—")
        2 -> (num("mem_used")?.let { (it/1e9).one()+" GB used" } ?: "Memory") to (mem?.let { "of "+(it/1e9).whole()+" GB" } ?: "—")
        3 -> (if (temp==null) "Temp" else if (temp>80) "Running hot" else "Comfortable") to "CPU package"
        4 -> "Downloading" to (num("net_up")?.let { (it/1e6).one()+" MB/s up" } ?: "—")
        else -> (num("disk_used")?.let { used -> disk?.let { ((it-used)/1e9).whole()+" GB free" } } ?: "Disk") to
            (disk?.let { "of "+(it/1e9).whole()+" GB" } ?: "—")
    }
}
@Composable fun Home(feed: Feed,scroll: ScrollState,mode: Int,editing: Boolean,edit: (Boolean)->Unit,
                     select: (Int)->Unit,bounds: MutableMap<String,Rect>,showAgent: (String)->Unit) {
    val app = appState.current
    val p = palette.current
    val scope = rememberCoroutineScope()
    var tiles by remember { mutableStateOf(readTiles(app.look.getString("grid",null),names.indices)
        ?: app.look.getString("layout",null)?.let(::oldTiles) ?: firstTiles) }
    fun save(values: List<Tile>) {
        tiles = values
        app.look.edit().putString("grid",values.joinToString(";")).apply()
    }
    val chosen = remember { mutableIntStateOf(-1) }
    val activity = androidx.activity.compose.LocalActivity.current as? MainActivity
    Box(Modifier.fillMaxSize()) {
    Column(fill.verticalScroll(scroll).padding(bottom=if (editing) 200.dp else 116.dp)) {
        val field by animateColorAsState(p.field,tween(p.ms(500),easing=css))
        Box(fill.height(398.dp).arrive(0).clip(RoundedCornerShape(bottomStart=40.dp,bottomEnd=40.dp)).background(field)) {
            val threshold = with(LocalDensity.current) { 400.dp.roundToPx() }
            val shown by remember(scroll,threshold) { derivedStateOf { scroll.value<threshold } }
            if (shown) Matrix(feed,mode,p)
            Row(fill.padding(start=20.dp,end=20.dp,top=22.dp),Arrangement.SpaceBetween,Alignment.CenterVertically) {
                val status = if (feed.online) "Laptop, live" else feed.seen?.let { "Last seen "+duration(clock.current-it)+" ago" } ?: "Laptop offline"
                T(status,15,p.fink,600)
                Spacer(Modifier.weight(1f))
                if (!editing) Box(Modifier.size(52.dp,44.dp).panel(p.fink,22).clickable(onClickLabel="Terminal") { activity?.terminal = true },Alignment.Center) {
                    T(">_",15,p.field,700,font=androidx.compose.ui.text.font.FontFamily.Monospace)
                }
                Spacer(Modifier.width(8.dp))
                Box(Modifier.height(44.dp).panel(p.fink,22).clickable { edit(!editing) }.padding(horizontal=18.dp),Alignment.Center) {
                    T(if (editing) "Done" else "Edit",14,p.field,600)
                }
            }
            Row(fill.align(Alignment.BottomCenter).padding(12.dp).panel(p.fink,28).padding(horizontal=18.dp,vertical=13.dp),
                Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
                val (left,right) = feed.stats.caption(mode,feed.laptop)
                T(left,18,p.field,600,Modifier.weight(1f),2,ls=-0.02f)
                T(right,14,p.field,m=Modifier.widthIn(max=174.dp),lines=2,ls=-0.01f)
            }
        }
        Column(fill.pad()) {
            val needs = feed.agents?.firstOrNull { it.str("state")=="needs" }
            if (needs!=null) {
                Space(12)
                AgentCard(needs,true,1,bounds,showAgent)
            }
            Space(10)
            Grid(tiles,mode,feed,editing,scroll,edit,::save,chosen) {
                if (it<6) {
                    select(it)
                    scope.launch { if (p.speed==0.0) scroll.scrollTo(0) else scroll.animateScrollTo(0) }
                }
            }
            if (editing) {
                Space(12)
                FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    for (id in names.indices) if (tiles.none { it.id==id }) Chip("Add "+names[id]) {
                        save(tiles+spot(Tile(id,0,tiles.maxOfOrNull { it.y+it.h } ?: 0,if (id<6) 2 else 4,2),tiles))
                    }
                }
            } else {
                Space(14)
                FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    if (!app.demo) Chip("Send clipboard") { app.link.files.shareClipboard() }
                    Chip("Files") { activity?.files = true }
                    if (feed.can.str("lock")=="on") Chip("Lock laptop") { app.link.tell("lock","Laptop locked") }
                }
            }
        }
    }
        val picked = tiles.firstOrNull { it.id==chosen.intValue && it.id<6 }
        if (editing && picked!=null) Row(Modifier.align(Alignment.BottomCenter).padding(start=16.dp,end=16.dp,bottom=112.dp)
            .panel(p.ink,30).horizontalScroll(rememberScrollState()).padding(6.dp),Arrangement.spacedBy(4.dp)) {
            tileStyles.forEachIndexed { i,name ->
                val on = picked.style==i
                Box(Modifier.height(44.dp).panel(if (on) p.field else p.ink,22).clickable {
                    app.buzz(8)
                    save(tiles.map { if (it.id==picked.id) it.copy(style=i) else it })
                }.padding(horizontal=14.dp),Alignment.Center) { T(name,14,if (on) p.fink else p.bg,600,lines=1) }
            }
        }
    }
}

// On a 360 dp screen a two-digit download rate and its unit exceed one column.
internal fun Modifier.fitReading() = this.layout { measurable, limits ->
    val row = measurable.measure(limits.copy(maxWidth=Constraints.Infinity,minWidth=0))
    val ratio = min(1f,limits.maxWidth.toFloat()/row.width.coerceAtLeast(1))
    layout(min(row.width,limits.maxWidth),row.height) {
        row.placeWithLayer(0,0) {
            transformOrigin = TransformOrigin(0f,0.5f)
            scaleX = ratio
            scaleY = ratio
        }
    }
}
