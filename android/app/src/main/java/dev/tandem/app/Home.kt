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
    var tiles by remember { mutableStateOf(app.look.getString("layout","0,1,8,3,4").orEmpty()
        .split(',').mapNotNull { it.toIntOrNull()?.takeIf { id -> id in 0..11 } }.distinctBy { it%6 }) }
    fun save(values: List<Int>) {
        tiles = values
        app.look.edit().putString("layout",values.joinToString(",")).apply()
    }
    Column(fill.verticalScroll(scroll).padding(bottom=116.dp)) {
        val field by animateColorAsState(p.field,tween(p.ms(500),easing=css))
        Box(fill.height(398.dp).arrive(0).clip(RoundedCornerShape(bottomStart=40.dp,bottomEnd=40.dp)).background(field)) {
            val threshold = with(LocalDensity.current) { 400.dp.roundToPx() }
            val shown by remember(scroll,threshold) { derivedStateOf { scroll.value<threshold } }
            if (shown) Matrix(feed,mode,p)
            Row(fill.padding(start=20.dp,end=20.dp,top=22.dp),Arrangement.SpaceBetween,Alignment.CenterVertically) {
                val status = if (feed.online) "Laptop, live" else feed.seen?.let { "Last seen "+duration(clock.current-it)+" ago" } ?: "Laptop offline"
                T(status,15,p.fink,600)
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
            Grid(tiles,mode,feed,editing,{ edit(true) },::save) {
                select(it)
                scope.launch { if (p.speed==0.0) scroll.scrollTo(0) else scroll.animateScrollTo(0) }
            }
            if (editing) {
                Space(12)
                FlowRow(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                    for (id in 0..5) if (tiles.none { it%6==id }) Chip("Add "+names[id]) { save(tiles+id) }
                }
            }
        }
    }
}
@Composable private fun Grid(content: List<Int>,mode: Int,feed: Feed,editing: Boolean,
                             edit: ()->Unit,save: (List<Int>)->Unit,choose: (Int)->Unit) {
    val p = palette.current
    val app = appState.current
    val cells = layout(content)
    var moving by remember { mutableIntStateOf(-1) }
    var delta by remember { mutableStateOf(Offset.Zero) }
    val current by rememberUpdatedState(content)
    val tap by rememberUpdatedState(choose)
    val change by rememberUpdatedState(save)
    val speed by rememberUpdatedState(p.speed)
    val scope = rememberCoroutineScope()
    BoxWithConstraints(fill.height(((cells.lastOrNull()?.row?.plus(1) ?: 0)*158).dp)) {
        val half = (maxWidth+10.dp)/2
        val px = with(LocalDensity.current) { half.toPx() }
        val h = with(LocalDensity.current) { 158.dp.toPx() }
        val margin = with(LocalDensity.current) { 20.dp.toPx() }
        cells.forEachIndexed { index,cell ->
            val id = cell.id
            key(id) {
                val x by animateFloatAsState(cell.column.toFloat(),tween(if (moving==id) 0 else p.ms(520),easing=springCurve))
                val y by animateFloatAsState(cell.row.toFloat(),tween(if (moving==id) 0 else p.ms(520),easing=springCurve))
                val angle = remember { Animatable(0f) }
                val press = remember { Animatable(1f) }
                val settle = remember { Animatable(Offset.Zero,Offset.VectorConverter) }
                LaunchedEffect(editing,p.speed,moving==id,index%2) {
                    angle.snapTo(0f)
                    if (editing && p.speed>0 && moving!=id) {
                        if (index%2==0) angle.snapTo(-0.55f)
                        while (true) {
                            angle.animateTo(0.55f,tween(if (angle.value==0f) 160 else 320,easing=CubicBezierEasing(0.42f,0f,0.58f,1f)))
                            angle.animateTo(-0.55f,tween(320,easing=CubicBezierEasing(0.42f,0f,0.58f,1f)))
                        }
                    }
                }
                val drag = moving==id
                Box(Modifier.zIndex(if (drag) 5f else 0f).width(half*cell.span-10.dp).height(148.dp)
                    .graphicsLayer {
                        translationX = x*px+(if (drag) delta.x else settle.value.x)
                        translationY = y*h+(if (drag) delta.y else settle.value.y)
                        rotationZ = angle.value
                        scaleX = press.value
                        scaleY = press.value
                        if (drag) {
                            shadowElevation = 22.dp.toPx()
                            shape = RoundedCornerShape(30.dp)
                        }
                    }.arrive(index+2)) {
                    val selected = id==mode
                    val bg by animateColorAsState(if (selected) p.field else p.card,tween(p.ms(350),easing=css))
                    val ink = if (selected) p.fink else p.ink
                    val dim = if (selected) p.fink else p.dim
                    Column(Modifier.fillMaxSize().panel(bg,30).pointerInput(id,editing,px) {
                        awaitEachGesture {
                            val down = awaitFirstDown()
                            if (!editing) {
                                val result = withTimeoutOrNull(480) {
                                    while (true) {
                                        val e = awaitPointerEvent().changes.first()
                                        val d = e.positionChange()
                                        if (e.isConsumed || abs(d.x)+abs(d.y)>4*density) return@withTimeoutOrNull false
                                        if (!e.pressed) break
                                    }
                                    true
                                }
                                if (result==null) {
                                    app.buzz(25)
                                    edit()
                                } else if (result) {
                                    app.buzz(10)
                                    tap(id)
                                    if (speed>0) scope.launch {
                                        press.snapTo(0.93f)
                                        press.animateTo(1f,tween(520,easing=springCurve))
                                    }
                                }
                            } else {
                                moving = id
                                delta = Offset.Zero
                                var cellsNow = layout(current)
                                fun origin(c: Cell) = Offset(c.column*px,c.row*h)
                                
                                try {
                                    while (true) {
                                        val e = awaitPointerEvent().changes.first()
                                        if (!e.pressed) break
                                        e.consume()
                                        val here = cellsNow.first { it.id==id }
                                        val point = origin(here)+e.position
                                        delta = point-down.position-origin(here)
                                        val target = cellsNow.indexOfFirst {
                                            val d = point-origin(it)
                                            it.id!=id && d.x>margin && d.y>margin &&
                                                d.x<px*it.span-margin-10*density && d.y<h-margin-10*density
                                        }
                                        if (target>=0) {
                                            val list = current.toMutableList()
                                            val old = list.indexOfFirst { it%6==id }
                                            if (old>=0 && target in list.indices) {
                                                list.add(target,list.removeAt(old))
                                                change(list)
                                                cellsNow = layout(list)
                                                delta = point-down.position-origin(cellsNow.first { it.id==id })
                                                app.buzz(6)
                                            }
                                        }
                                    }
                                } finally {
                                    val from = delta
                                    moving = -1
                                    scope.launch {
                                        settle.snapTo(from)
                                        settle.animateTo(Offset.Zero,tween(if (speed>0) 520 else 0,easing=springCurve))
                                    }
                                }
                            }
                        }
                    }.padding(horizontal=18.dp,vertical=15.dp),Arrangement.SpaceBetween) {
                        T(names[id],14,dim,500,Modifier.padding(start=if (editing) 26.dp else 0.dp),lines=1)
                        Row(Modifier.fitReading(),verticalAlignment=Alignment.Bottom) {
                            val v = feed.stats.value(id)
                            Digits(v,54,ink)
                            if (v!="—") T(units[id],15,dim,500,Modifier.padding(start=5.dp,bottom=5.dp),1)
                        }
                        Spark(feed.history[id],ink)
                    }
                    if (editing) for (side in 0..1) {
                        Box(Modifier.align(if (side==0) Alignment.TopStart else Alignment.TopEnd)
                            .offset(if (side==0) (-6).dp else 6.dp,(-6).dp).size(44.dp).panel(p.bg,22)
                            .padding(4.dp).panel(p.ink,18).clickable {
                                val next = content.toMutableList()
                                if (side==0) next.removeAt(index) else next[index]=(next[index]+6)%12
                                change(next)
                            },Alignment.Center) { IconAt(7+side,p.bg,18) }
                    }
                }
            }
        }
    }
}

// On a 360 dp screen a two-digit download rate and its unit exceed one column.
private fun Modifier.fitReading() = this.layout { measurable, limits ->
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
