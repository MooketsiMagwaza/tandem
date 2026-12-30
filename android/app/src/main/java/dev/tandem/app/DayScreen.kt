package dev.tandem.app

import android.text.format.DateFormat
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import java.text.SimpleDateFormat
import java.util.*
import kotlin.math.*

private val series = listOf("CPU","Memory","Temp","Battery","Network","Power")
private val signs = listOf("%","%","°","%"," MB/s"," W")
private val spans = listOf(6 to "6 hours",24 to "24 hours",168 to "7 days")

/** The laptop over the last hours: six readings under one cursor, and what the agents did meanwhile. */
@Composable fun Day(feed: Feed) {
    val p = palette.current
    val app = appState.current
    val context = LocalContext.current
    val now = clock.current
    val view = remember(feed.day) { DayView(feed.day) }
    var chosen by androidx.compose.runtime.saveable.rememberSaveable { mutableIntStateOf(0) }
    val k = if (chosen<view.kept) chosen else 0
    // Follows the newest reading until a moment is picked.
    var picked by remember(app.span) { mutableStateOf<Long?>(null) }
    val clockFormat = remember { SimpleDateFormat(if (DateFormat.is24HourFormat(context)) "HH:mm" else "h:mm a",Locale.getDefault()) }
    val dayFormat = remember { SimpleDateFormat(if (DateFormat.is24HourFormat(context)) "EEE HH:mm" else "EEE h a",Locale.getDefault()) }
    fun time(ms: Long?) = ms?.let { (if (app.span>24) dayFormat else clockFormat).format(Date(it)) } ?: "—"
    val sel = picked?.let { t -> if (view.start!=null && view.step!=null) ((t-view.start)/view.step).toInt().takeIf { it in 0..47 } else null } ?: view.last ?: 47
    fun pick(i: Int) {
        if (i !in 0..47 || i==sel && picked!=null) return
        picked = view.at(i)?.plus((view.step ?: 0)/2)
        app.buzz(4)
    }
    Heading("Last "+spans.first { it.first==app.span }.second)
    Column(fill.pad()) {
        LinkNote(feed)
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            for ((h,name) in spans) Chip(name,app.span==h) { app.buzz(8); app.look(h) }
        }
        Space(10)
        if (feed.day==null || view.hours!=app.span) {
            val stage = feed.stage(now)
            Waiting(if (stage==Stage.Live) "Fetching the last ${spans.first { it.first==app.span }.second}" else "The chart goes here",
                if (stage!=Stage.Live) "It comes from your laptop, so it needs the connection." else null,stage!=Stage.Offline)
            return@Column
        }
        if (view.last==null) {
            Waiting("Nothing recorded yet","Your laptop saves a reading every 30 seconds while Tandem runs. The first ones appear within a minute.",false)
            return@Column
        }
        for (row in 0 until view.kept/2) {
            if (row>0) Space(8)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                for (i in row*2..row*2+1) {
                    val on = i==k
                    val bg by animateColorAsState(if (on) p.field else p.card,tween(p.ms(220)))
                    val ink = if (on) p.fink else p.ink
                    val v = view.series[i].getOrNull(sel)
                    Column(Modifier.weight(1f).panel(bg,28).selectable(on) { app.buzz(8); chosen = i }.padding(horizontal=18.dp,vertical=13.dp)) {
                        T(series[i],14,if (on) p.fink else p.dim,500,lines=1)
                        Row(verticalAlignment=Alignment.Bottom) {
                            if (v==null) T(if (view.covered(i)==0) "No sensor" else "No reading",16,ink,500,Modifier.height(44.dp).wrapContentHeight(),1)
                            else { Figures(figure(i,v),44,ink); T(signs[i].trim(),15,ink,500,Modifier.padding(start=3.dp,bottom=5.dp),1) }
                        }
                    }
                }
            }
        }
        Space(8)
        Column(fill.panel(p.card,32).padding(start=16.dp,end=16.dp,top=16.dp,bottom=12.dp)) {
            Row(verticalAlignment=Alignment.CenterVertically) {
                T(series[k],16,p.ink,600,Modifier.weight(1f),1)
                T(time(view.at(sel))+" to "+time(view.at(sel+1)),14,p.dim,500,lines=1)
            }
            Space(12)
            Chart(view,k,sel,now,::pick)
            Space(6)
            Row(fill,Arrangement.SpaceBetween) {
                for (i in listOf(0,16,32,47)) T(if (i==47) "Now" else time(view.at(i)),13,p.dim,lines=1)
            }
            Space(10)
            Row(fill,Arrangement.spacedBy(8.dp),Alignment.CenterVertically) {
                for ((by,icon) in listOf(-1 to 6,1 to 5)) {
                    if (by>0) T(if (tools.any { view.worked(it.first,now)>0 }) "Lines show agents at work" else "No agents worked in this time",13,p.dim,m=Modifier.weight(1f),center=true)
                    Box(Modifier.size(48.dp).panel(p.chip,24).clickable(enabled=sel+by in 0..47,onClickLabel=if (by<0) "Earlier" else "Later") { pick(sel+by) },Alignment.Center) { IconAt(icon,p.ink,18) }
                }
            }
        }
        Space(8)
        Column(fill.panel(p.card,32).padding(18.dp)) {
            val low = view.low(k)
            val high = view.high(k)
            Row {
                for ((name,i) in listOf("Lowest" to low,"Highest" to high)) Column(Modifier.weight(1f).clickable(enabled=i!=null) { i?.let(::pick) }) {
                    T(name,14,p.dim,500)
                    T(i?.let { view.series[k][it]?.let { v -> figure(k,v)+signs[k] } } ?: "—",22,p.ink,600,h=1.25f,ls=-0.02f)
                    T(time(i?.let(view::at)),13,p.dim)
                }
            }
            if (view.covered(k)<48) { Space(8); T("${view.covered(k)} of 48 parts have readings. Gaps are when the laptop was off or asleep.",13,p.dim) }
        }
        Space(8)
        Column(fill.panel(p.card,32).padding(18.dp)) {
            T("Agents",16,p.ink,600)
            Space(8)
            for ((tool,name) in tools) {
                val total = view.worked(tool,now)
                Row(Modifier.padding(vertical=4.dp),Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
                    Mark(tool,20)
                    T(name,15,p.ink,500,Modifier.weight(1f))
                    T(if (total==0L) "Didn’t work" else shortly(total),15,if (total==0L) p.dim else p.ink,600)
                }
            }
            val here = view.during(sel,sel,now)
            Space(8)
            T(time(view.at(sel))+" to "+time(view.at(sel+1)),14,p.dim,500)
            if (here.isEmpty()) T("No agents at work",15,p.dim)
            for ((r,length) in here.sortedByDescending { it.second }.take(5)) Row(Modifier.padding(top=6.dp),Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
                Mark(r.str("tool"),16)
                T(r.str("title") ?: (toolName(r.str("tool"))+" session"),15,p.ink,m=Modifier.weight(1f),lines=1)
                T(shortly(length),14,p.dim,lines=1)
            }
        }
    }
}
private fun Modifier.selectable(on: Boolean,pick: ()->Unit) = semantics { selected = on; role = Role.RadioButton }.clickable(onClick=pick)

@Composable private fun Chart(view: DayView,k: Int,sel: Int,now: Long,pick: (Int)->Unit) {
    val p = palette.current
    val live by rememberUpdatedState(pick)
    val dots = remember { Dots() }
    val values = view.series[k]
    val top = ceiling(k,values)
    // Runs that overlap get a line each, up to three.
    val lanes = remember(view,now/60000) {
        val ends = LongArray(3) { Long.MIN_VALUE }
        view.during(0,47,now).map { it.first }.sortedBy { it.long("start") }.mapNotNull { r ->
            val from = r.long("start")!!
            val i = ends.indices.firstOrNull { ends[it]<=from } ?: return@mapNotNull null
            ends[i] = r.long("end") ?: now
            Triple(i,from,ends[i])
        }
    }
    Canvas(fill.height(224.dp).semantics {
        contentDescription = "Chart"
        stateDescription = values.getOrNull(sel)?.let { figure(k,it)+signs[k] } ?: "No reading"
        progressBarRangeInfo = ProgressBarRangeInfo(sel.toFloat(),0f..47f,46)
        setProgress { live(it.roundToInt().coerceIn(0,47)); true }
    }.pointerInput(Unit) { detectTapGestures { live((it.x/size.width*48).toInt().coerceIn(0,47)) } }
     .pointerInput(Unit) { detectHorizontalDragGestures { change,_ -> change.consume(); live((change.position.x/size.width*48).toInt().coerceIn(0,47)) } }) {
        val g = drawContext.canvas.nativeCanvas
        g.save()
        g.scale(density,density)
        dots.shape = p.shape
        val s = size.width/density/48.0
        val rows = floor(200/s).toInt()
        for (c in 0..47) {
            val v = values.getOrNull(c)?.div(top) ?: continue
            val lens = 1+0.3*exp(-(c-sel)*(c-sel)/4.0)
            for (j in 0 until rows) {
                val on = v*rows>j || j==0
                dots.point(if (on) dots.high else dots.low,(c+0.5)*s,200-(j+0.5)*s,s*(if (on) 0.4 else 0.13)*lens)
            }
            dots.paint.color = (if (c==sel) p.ink else p.acc).toArgb()
            g.drawPath(dots.high,dots.paint)
            dots.paint.color = p.ink.toArgb()
            dots.paint.alpha = 46
            g.drawPath(dots.low,dots.paint)
            dots.paint.alpha = 255
            dots.high.rewind()
            dots.low.rewind()
        }
        dots.paint.color = p.ink.toArgb()
        g.drawRect(((sel+0.5)*s-0.75).toFloat(),0f,((sel+0.5)*s+0.75).toFloat(),200f,dots.paint.apply { alpha = if (values.getOrNull(sel)==null) 160 else 60 })
        dots.paint.alpha = 255
        val start = view.start ?: 0
        val step = view.step ?: 1
        for ((lane,from,to) in lanes) {
            val a = ((from-start).toDouble()/step*s).coerceAtLeast(0.0)
            val b = ((to-start).toDouble()/step*s).coerceIn(a+2,48*s)
            g.drawRoundRect(a.toFloat(),206f+lane*6,b.toFloat(),209f+lane*6,1.5f,1.5f,dots.paint)
        }
        g.restore()
    }
}
