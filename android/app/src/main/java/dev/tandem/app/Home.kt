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
import androidx.compose.ui.semantics.*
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
            "charging" -> "Plugged in" to (minutes?.let { shortly(it*60000)+" to full" } ?: "Charging")
            "full" -> "Plugged in" to "Full"
            "discharging" -> "On battery" to (minutes?.let { shortly(it*60000)+" left" } ?: "Working out time left")
            "idle" -> "Plugged in" to "Not charging"
            else -> "Battery" to (if (b.num("level")==null) "None found" else "")
        }
        1 -> (when {
            cpu==null -> "CPU"
            cpu>70 -> "Working hard"
            cpu>35 -> "Busy"
            else -> "Taking it easy"
        }) to (laptop.long("threads")?.let { "$it threads" } ?: "")
        2 -> (num("mem_used")?.let { (it/1e9).one()+" GB used" } ?: "Memory") to (mem?.let { "of "+(it/1e9).whole()+" GB" } ?: "")
        3 -> (if (temp==null) "Temp" else if (temp>80) "Running hot" else "Comfortable") to "CPU package"
        4 -> "Downloading" to (num("net_up")?.let { (it/1e6).one()+" MB/s up" } ?: "")
        else -> (num("disk_used")?.let { used -> disk?.let { ((it-used)/1e9).whole()+" GB free" } } ?: "Disk") to
            (disk?.let { "of "+(it/1e9).whole()+" GB" } ?: "")
    }
}
@Composable fun Home(feed: Feed,scroll: ScrollState,editing: Boolean,edit: (Boolean)->Unit,gallery: ()->Unit,
                     bounds: MutableMap<String,Rect>,showAgent: (String)->Unit) {
    val app = appState.current
    val p = palette.current
    val scope = rememberCoroutineScope()
    val chosen = remember { mutableIntStateOf(-1) }
    val activity = androidx.activity.compose.LocalActivity.current as? MainActivity
    val mode = app.board.layout.display
    val now = clock.current
    val stage = feed.stage(now)
    val name = laptopName()
    Box(Modifier.fillMaxSize()) {
    Column(fill.verticalScroll(scroll).padding(bottom=if (editing) 300.dp else 116.dp)) {
        val field by animateColorAsState(p.field,tween(p.ms(500),easing=css))
        Box(fill.height(324.dp).clip(RoundedCornerShape(bottomStart=40.dp,bottomEnd=40.dp)).background(field)) {
            val threshold = with(LocalDensity.current) { 326.dp.roundToPx() }
            val shown by remember(scroll,threshold) { derivedStateOf { scroll.value<threshold } }
            if (shown) Matrix(feed,mode,p,stage!=Stage.Offline)
            Row(fill.padding(start=20.dp,end=16.dp,top=18.dp),Arrangement.spacedBy(8.dp),Alignment.CenterVertically) {
                Column(Modifier.weight(1f).then(if (stage==Stage.Offline && !feed.removed) Modifier.clickable(onClickLabel="Try again") { app.buzz(8); app.retryNow() } else Modifier)
                    .semantics(mergeDescendants=true) { liveRegion = LiveRegionMode.Polite }) {
                    T(feed.status(now,name).replaceFirstChar(Char::uppercase),15,p.fink,600,lines=1,h=1.3f)
                    if (stage!=Stage.Live) T(if (feed.removed) "Unpair in Look to pair again" else if (stage==Stage.Offline && !feed.refused && !app.demo) app.connectionStatus().label else if (stage==Stage.Offline) (feed.seen?.let { ago(now-it).replaceFirstChar(Char::uppercase)+". " } ?: "")+"Tap to retry" else feed.seen?.let { "Readings from "+ago(now-it) } ?: "No readings yet",13,p.fink,lines=1,h=1.3f)
                }
                if (!editing) Box(Modifier.size(44.dp).panel(p.fink,22).clickable(onClickLabel="Device messages") { activity?.files = true },Alignment.Center) {
                    IconAt(13,p.field,21)
                }
                if (!editing) Box(Modifier.size(52.dp,44.dp).panel(p.fink,22).clickable(onClickLabel="Terminal") { activity?.terminal = true },Alignment.Center) {
                    T(">_",15,p.field,700,font=androidx.compose.ui.text.font.FontFamily.Monospace)
                }
                Box(Modifier.height(44.dp).panel(p.fink,22).clickable { edit(!editing) }.padding(horizontal=18.dp),Alignment.Center) {
                    T(if (editing) "Done" else "Edit",14,p.field,600)
                }
            }
            Row(fill.align(Alignment.BottomCenter).padding(12.dp).panel(p.fink,28).padding(horizontal=18.dp,vertical=13.dp),
                Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
                val (left,right) = if (feed.stats==null) feed.waiting(now,names[mode].lowercase(),name).replaceFirstChar(Char::uppercase) to ""
                    else feed.stats.caption(mode,feed.laptop)
                T(left,18,p.field,600,Modifier.weight(1f),2,h=1.25f,ls=-0.02f)
                if (right.isNotEmpty()) T(right,14,p.field,m=Modifier.widthIn(max=174.dp),lines=2,ls=-0.01f)
            }
        }
        Column(fill.pad()) {
            val waiting = if (feed.online) feed.agents.orEmpty().filter { it.str("state")=="needs" } else emptyList()
            waiting.firstOrNull()?.let {
                Space(12)
                AgentCard(it,true,1,bounds,showAgent)
                if (waiting.size>1) T("${waiting.size-1} more waiting in Agents",14,p.dim,m=Modifier.padding(start=16.dp,top=6.dp))
            }
            Space(10)
            Grid(feed,editing,scroll,edit,chosen) {
                if (it<6) {
                    app.board.set(app.board.layout.show(it))
                    if (!editing) app.board.done()
                    scope.launch { if (p.speed==0.0) scroll.scrollTo(0) else scroll.animateScrollTo(0) }
                } else if (it==7) activity?.page?.invoke(1)
                else act(it,app,activity)
            }
            if (app.board.layout.tiles.isEmpty()) {
                T("No widgets here",18,p.ink,600)
                Space(10)
                Chip("Add widgets",true) { gallery() }
            }
        }
    }
        if (editing) EditBar(chosen.intValue,gallery,Modifier.align(Alignment.BottomCenter).padding(start=14.dp,end=14.dp,bottom=92.dp))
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
