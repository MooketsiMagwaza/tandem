package dev.tandem.app

import android.animation.ValueAnimator
import androidx.compose.animation.*
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.hapticfeedback.*
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import kotlin.math.*
import kotlinx.coroutines.*

private val gap = 10.dp
private val rowHeight = 69.dp
/** Moves like the launcher: quick, and without going past the target. */
/** While editing, a short hold is enough to pick a tile up. A quicker swipe still scrolls the page. */
private const val GRAB = 130L
private val glide = spring(dampingRatio=0.86f,stiffness=520f,visibilityThreshold=0.5f)

/**
 * The tiles on the home screen. Hold one to pick it up and it follows the finger exactly; the others make room once.
 * Let go and it stays selected, with a corner to pull and its sizes in the bar below.
 */
@Composable internal fun Grid(feed: Feed,editing: Boolean,scroll: ScrollState,
                              edit: (Boolean)->Unit,chosenState: MutableIntState,choose: (Int)->Unit) {
    val app = appState.current
    val board = app.board
    val tiles = board.layout.tiles
    fun save(next: List<Tile>) = board.set(board.layout.copy(tiles=next))
    val density = LocalDensity.current
    val screen = LocalWindowInfo.current.containerSize.height
    val feel = LocalHapticFeedback.current
    val scope = rememberCoroutineScope()
    val live by rememberUpdatedState(tiles)
    /** The tiles as they were when the finger went down, and the preview the others are gliding to. */
    var base by remember { mutableStateOf<List<Tile>?>(null) }
    var preview by remember { mutableStateOf<List<Tile>?>(null) }
    var held by remember { mutableIntStateOf(-1) }
    var chosen by chosenState
    /** Top left corner of the held tile, in pixels, straight from the finger. */
    var at by remember { mutableStateOf(Offset.Zero) }
    var edge by remember { mutableFloatStateOf(0f) }
    /** Where the grid begins on the screen. */
    var start by remember { mutableFloatStateOf(0f) }
    LaunchedEffect(editing) { if (!editing) chosen = -1 }
    val shown = preview ?: tiles
    BoxWithConstraints(fill) {
        val room = with(density) { gap.toPx() }
        val cellX = (constraints.maxWidth+room)/COLUMNS
        val cellY = with(density) { (rowHeight+gap).toPx() }
        val rows = shown.maxOfOrNull { it.y+it.h } ?: 0
        // While something is held there is a spare row to drop it in.
        val tall by animateDpAsState((rowHeight+gap)*(rows+if (held>=0) 2 else 0),spring(stiffness=400f))
        /** Keeps the new order, or puts everything back when the gesture was taken away. */
        fun drop(keep: Boolean=true) {
            if (keep) preview?.let { save(tidy(it)) }
            held = -1
            edge = 0f
            base = null
            preview = null
        }
        fun hover() {
            val from = base ?: return
            val t = from.first { it.id==held }
            val next = arrange(from,t.copy(x=(at.x/cellX).roundToInt().coerceIn(0,COLUMNS-t.w),y=(at.y/cellY).roundToInt().coerceAtLeast(0)))
            if (next!=preview) {
                if (preview!=null) feel.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                preview = next
            }
        }
        // A new widget is of no use below the fold.
        LaunchedEffect(board.added) {
            val t = board.layout.tiles.firstOrNull { it.id==board.added } ?: return@LaunchedEffect
            edit(true)
            withFrameNanos { }
            chosen = t.id
            board.added = -1
        }
        // The selected widget and its corner stay clear of the bar at the bottom.
        val focus = tiles.firstOrNull { it.id==chosen }?.takeIf { editing && base==null }
        LaunchedEffect(focus?.id,focus?.y,focus?.h) {
            if (focus==null) return@LaunchedEffect
            withFrameNanos { }
            val above = start+focus.y*cellY-with(density) { 60.dp.toPx() }
            val below = start+(focus.y+focus.h)*cellY-screen+with(density) { 230.dp.toPx() }
            val by = if (below>0) minOf(below,above) else if (above<0) above else 0f
            if (by!=0f) scroll.animateScrollBy(by)
        }
        // Near the top or bottom of the screen the page moves along, and the tile stays under the finger.
        LaunchedEffect(held) {
            while (held>=0) {
                withFrameNanos { }
                if (edge!=0f) {
                    val moved = scroll.scrollBy(edge)
                    if (moved!=0f) { at += Offset(0f,moved); hover() }
                }
            }
        }
        Box(fill.onGloballyPositioned { start = it.positionInRoot().y }.height(tall)) {
            for (t in shown.sortedBy { it.id }) key(t.id) {
                val moving = held==t.id && base!=null
                val place = remember { Animatable(Offset(t.x*cellX,t.y*cellY),Offset.VectorConverter) }
                val size = remember { Animatable(Offset(t.w*cellX-room,t.h*cellY-room),Offset.VectorConverter) }
                val smooth = ValueAnimator.areAnimatorsEnabled()
                LaunchedEffect(t.x,t.y,moving,cellX) {
                    if (moving) return@LaunchedEffect
                    val to = Offset(t.x*cellX,t.y*cellY)
                    if (smooth) place.animateTo(to,spring(glide.dampingRatio,glide.stiffness,Offset.VisibilityThreshold)) else place.snapTo(to)
                }
                LaunchedEffect(t.w,t.h,cellX) {
                    val to = Offset(t.w*cellX-room,t.h*cellY-room)
                    if (smooth) size.animateTo(to,spring(glide.dampingRatio,glide.stiffness,Offset.VisibilityThreshold)) else size.snapTo(to)
                }
                val lift by animateFloatAsState(if (moving) 1f else 0f,spring(stiffness=700f))
                var top by remember { mutableFloatStateOf(0f) }
                val picked by rememberUpdatedState(editing)
                fun pick() {
                    held = t.id
                    chosen = t.id
                    base = live
                    at = place.value
                    preview = live
                }
                fun follow(change: PointerInputChange) {
                    at += change.positionChange()
                    change.consume()
                    val y = top+change.position.y
                    val zone = 110*density.density
                    val step = 9*density.density
                    edge = when {
                        y<zone -> -step*(1-y/zone).coerceIn(0f,1f)
                        y>screen-zone*1.6f -> step*((y-screen+zone*1.6f)/zone).coerceIn(0f,1f)
                        else -> 0f
                    }
                    hover()
                }
                fun release(keep: Boolean) {
                    val from = at
                    scope.launch { place.snapTo(from); drop(keep) }
                }
                Box(Modifier.zIndex(if (moving) 3f else if (chosen==t.id) 2f else 0f)
                    .onGloballyPositioned { top = it.positionInRoot().y }
                    .layout { m,_ ->
                        val s = size.value
                        val c = m.measure(Constraints.fixed(s.x.roundToInt().coerceAtLeast(1),s.y.roundToInt().coerceAtLeast(1)))
                        layout(c.width,c.height) {
                            val o = if (moving) at else place.value
                            c.placeWithLayer(o.x.roundToInt(),o.y.roundToInt()) {
                                scaleX = 1+lift*0.04f
                                scaleY = 1+lift*0.04f
                                shadowElevation = lift*18*density.density
                                shape = RoundedCornerShape(30.dp)
                            }
                        }
                    }) {
                    Box(Modifier.fillMaxSize().semantics {
                        customActions = listOfNotNull(
                            CustomAccessibilityAction("Move earlier") { board.set(board.layout.step(t.id,-1)); true },
                            CustomAccessibilityAction("Move later") { board.set(board.layout.step(t.id,1)); true },
                            CustomAccessibilityAction("Next size") {
                                val all = sizes(t.id)
                                val (w,h) = all[(all.indexOf(t.w to t.h)+1)%all.size]
                                board.set(mend(board.layout.display,board.layout.tiles.map { if (it.id==t.id) it.copy(w=w,h=h) else it })); true
                            },
                            CustomAccessibilityAction("Remove") { board.set(board.layout.remove(t.id)); true })
                        onClick(if (t.id<6) "Show on the big display" else "Open") { choose(t.id); true }
                    }.pointerInput(t.id) {
                        awaitEachGesture {
                            val down = awaitFirstDown()
                            // Straight away for the tile that is selected, after a short hold for the others.
                            val now = picked && chosen==t.id
                            val lifted = if (now) awaitTouchSlopOrCancellation(down.id) { c,_ -> c.consume() }
                                else if (picked) awaitHold(down) else awaitLongPressOrCancellation(down.id)
                            if (lifted==null) {
                                val up = currentEvent.changes.firstOrNull { it.id==down.id }
                                // A quick swipe can end before the pages take it over. Only a finger that stayed put is a tap.
                                if (up!=null && !up.pressed && !up.isConsumed && (up.position-down.position).getDistance()<viewConfiguration.touchSlop) { if (picked) chosen = if (chosen==t.id) -1 else t.id else { app.buzz(10); choose(t.id) } }
                                return@awaitEachGesture
                            }
                            feel.performHapticFeedback(HapticFeedbackType.LongPress)
                            pick()
                            edit(true)
                            var whole = false
                            try { whole = drag(lifted.id,::follow) } finally { release(whole) }
                        }
                    }) {
                        TileFace(t,feed)
                        // While editing, a widget's own buttons would only get in the way.
                        if (editing) Box(Modifier.matchParentSize())
                    }
                    if (editing) {
                        if (chosen==t.id && !moving) Corner(t,cellX,cellY,{ base = live; base }) { next,done ->
                            if (done) drop(next!=null) else if (next!=preview) {
                                feel.performHapticFeedback(HapticFeedbackType.SegmentFrequentTick)
                                preview = next
                            }
                        }
                        if (!moving) Box(Modifier.align(Alignment.TopStart).offset((-12).dp,(-12).dp).size(44.dp)
                            .clickable(onClickLabel="Remove "+names[t.id]) { app.buzz(10); board.set(board.layout.remove(t.id)) },Alignment.Center) {
                            Box(Modifier.size(28.dp).panel(palette.current.ink,14),Alignment.Center) { IconAt(7,palette.current.bg,16) }
                        }
                    }
                }
            }
        }
    }
}
/** Stays put for a moment: then the tile is held. Moves or lets go before that: then it was a scroll or a tap. */
private suspend fun AwaitPointerEventScope.awaitHold(down: PointerInputChange): PointerInputChange? {
    var last = down
    var held = true
    withTimeoutOrNull(GRAB) {
        while (held) {
            val c = awaitPointerEvent().changes.firstOrNull { it.id==down.id }
            if (c==null || !c.pressed || c.isConsumed || (c.position-down.position).getDistance()>viewConfiguration.touchSlop) held = false else last = c
        }
    }
    return last.takeIf { held }
}
/** One corner to pull, large enough for a thumb. It sits where there is room to pull it to. */
@Composable private fun BoxScope.Corner(t: Tile,cellX: Float,cellY: Float,start: ()->List<Tile>?,change: (List<Tile>?,Boolean)->Unit) {
    val p = palette.current
    val side = remember(t.id) { corner(t) }
    Box(Modifier.matchParentSize().border(2.5.dp,p.acc,RoundedCornerShape(30.dp)))
    Box(Modifier.align(if (side>0) Alignment.BottomEnd else Alignment.BottomStart).offset((side*10).dp,10.dp).size(56.dp)
        .semantics { contentDescription = "Pull to resize" }.pointerInput(t.id) {
        var from: List<Tile>? = null
        var pulled = Offset.Zero
        // The corner moves with the tile it resizes, so the way it has travelled is added back.
        detectDragGestures(onDragStart={ from = start(); pulled = Offset.Zero },
            onDragEnd={ change(from,true) },onDragCancel={ change(null,true) }) { c,by ->
            c.consume()
            pulled += by
            from?.let { all -> change(arrange(all,grow(all.first { it.id==t.id },side,pulled.x/cellX,pulled.y/cellY)),false) }
        }
    },Alignment.Center) {
        Box(Modifier.size(34.dp).panel(p.bg,17).padding(3.dp).panel(p.acc,14),Alignment.Center) {
            Canvas(Modifier.size(14.dp)) {
                val w = 2.dp.toPx()
                val a = Offset(if (side>0) 0f else size.width,0f)
                val b = Offset(size.width-a.x,size.height)
                drawLine(p.bg,a,b,w,StrokeCap.Round)
                for (e in listOf(a,b)) {
                    val x = if (e.x==0f) 1 else -1
                    val y = if (e.y==0f) 1 else -1
                    drawLine(p.bg,e,e+Offset(x*size.width*0.45f,0f),w,StrokeCap.Round)
                    drawLine(p.bg,e,e+Offset(0f,y*size.height*0.45f),w,StrokeCap.Round)
                }
            }
        }
    }
}

@Composable internal fun TileFace(t: Tile,feed: Feed) {
    val p = palette.current
    if (t.id==6) return PlayingTile(t,feed)
    if (t.id==7) return UsageTile(t,feed)
    if (t.id>7) return ActionTile(t,feed)
    val bg = p.card
    val ink = p.ink
    val dim = p.dim
    val value = feed.stats.value(t.id)
    val none = value=="—"
    val small = t.w==1
    val stage = feed.stage(clock.current)
    // A number that is missing says why. A dash would leave you guessing.
    val why = if (feed.stats!=null) (if (t.id==3) "No sensor" else if (t.id==0) "No battery" else if (feed.online) "Measuring" else "No reading") else when (stage) {
        Stage.Live -> "Waiting"
        Stage.Connecting -> "Connecting"
        Stage.Offline -> "Offline"
    }
    @Composable fun reading(size: Int) = if (none) T(why,if (small) 11 else if (size>40) 18 else 15,ink,600,lines=1) else Row(Modifier.fitReading(),verticalAlignment=Alignment.Bottom) {
        Digits(value,size,ink)
        T(units[t.id],if (size>40) 15 else 12,dim,500,Modifier.padding(start=3.dp,bottom=(size/11).dp),1)
    }
    if (t.h==1) {
        if (small) Column(Modifier.fillMaxSize().panel(bg,26).padding(horizontal=10.dp,vertical=9.dp),Arrangement.SpaceBetween) {
            T(names[t.id],12,dim,500,lines=1)
            reading(26)
        } else Row(Modifier.fillMaxSize().panel(bg,26).padding(horizontal=18.dp),Arrangement.SpaceBetween,Alignment.CenterVertically) {
            T(names[t.id],14,dim,500,lines=1)
            if (t.w>2) Box(Modifier.weight(1f).padding(horizontal=16.dp)) { Spark(feed.history[t.id],ink) }
            reading(34)
        }
        return
    }
    if (none) return Column(Modifier.fillMaxSize().panel(bg,30).padding(horizontal=if (small) 12.dp else 18.dp,vertical=15.dp),Arrangement.SpaceBetween) {
        T(names[t.id],if (small) 12 else 14,dim,500,lines=1)
        reading(54)
        Lattice(fill.height(if (t.h>2) 81.dp else 27.dp),ink,feed.stats==null && stage!=Stage.Offline)
    }
    if (t.style>0) return Column(Modifier.fillMaxSize().panel(bg,30).drawBehind {
        if (t.style==3) fillDots((feed.stats.level(t.id) ?: 0.0).toFloat(),ink)
    }.padding(horizontal=if (small) 12.dp else 18.dp,vertical=15.dp)) {
        Row(verticalAlignment=Alignment.CenterVertically) {
            T(names[t.id],if (small) 12 else 14,dim,500,Modifier.weight(1f),1)
            if (t.style==1 && !small) T(value+units[t.id],14,ink,600,lines=1)
        }
        when (t.style) {
            1 -> { Space(8); Graph(feed.history[t.id],ink,Modifier.weight(1f)) }
            2 -> Dial(feed.stats.level(t.id),ink,Modifier.weight(1f)) { reading(if (small) 20 else if (t.h>2 && t.w>2) 54 else if (t.id==4) 22 else 32) }
            3 -> { Spacer(Modifier.weight(1f)); reading(if (small) 30 else 54) }
            else -> Box(Modifier.weight(1f).fillMaxWidth(),Alignment.CenterStart) { reading(if (small) 30 else if (t.h>2 && t.w>2) 110 else 64) }
        }
    }
    Column(Modifier.fillMaxSize().panel(bg,30).padding(horizontal=if (small) 12.dp else 18.dp,vertical=15.dp),Arrangement.SpaceBetween) {
        T(names[t.id],if (small) 12 else 14,dim,500,lines=1)
        reading(if (small) 30 else 54)
        Spark(feed.history[t.id],ink,4+(t.h-2)*10)
    }
}
/** The whole tile as a graph: columns of dots, newest on the right. */
@Composable private fun Graph(samples: List<Double?>,ink: Color,m: Modifier) = Canvas(m.fillMaxWidth()) {
    val step = 7.dp.toPx()
    val cols = (size.width/step).toInt()
    val rows = (size.height/step).toInt().coerceAtLeast(1)
    for (c in 0 until cols) {
        val v = samples.getOrNull(samples.size-cols+c)
        for (r in 0 until rows) {
            val on = v!=null && (r==0 || v*rows>r+0.35)
            drawCircle(ink,(if (on) 2.6f else 0.9f).dp.toPx(),Offset(size.width-(cols-c-0.5f)*step,size.height-(r+0.5f)*step),if (on) 1f else 0.35f)
        }
    }
}
@Composable private fun Dial(level: Double?,ink: Color,m: Modifier,inside: @Composable ()->Unit) {
    val part by animateFloatAsState((level ?: 0.0).toFloat(),tween(palette.current.ms(700)))
    Box(m.fillMaxWidth(),Alignment.Center) {
        Canvas(Modifier.matchParentSize()) {
            val r = min(size.width,size.height)/2-4.dp.toPx()
            val n = (2*PI*r/8.dp.toPx()).toInt().coerceIn(12,72)
            for (i in 0 until n) {
                val a = i*2*PI/n-PI/2
                val on = (part*n-i).coerceIn(0f,1f)
                drawCircle(ink,(1.2f+1.9f*on).dp.toPx(),center+Offset((cos(a)*r).toFloat(),(sin(a)*r).toFloat()),0.35f+0.65f*on)
            }
        }
        inside()
    }
}
private fun DrawScope.fillDots(level: Float,ink: Color) {
    val step = 9.dp.toPx()
    val cols = (size.width/step).toInt()
    val rows = (size.height/step).toInt()
    val x = (size.width-(cols-1)*step)/2
    val y = (size.height-(rows-1)*step)/2
    for (r in 0 until rows) for (c in 0 until cols) {
        val on = (level*rows-(rows-1-r)).coerceIn(0f,1f)
        drawCircle(ink,(0.9f+2.1f*on).dp.toPx(),Offset(x+c*step,y+r*step),0.12f+0.13f*on)
    }
}
