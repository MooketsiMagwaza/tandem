package dev.tandem.app

import android.os.Build
import androidx.compose.foundation.interaction.collectIsPressedAsState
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

import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.IntOffset
import java.text.SimpleDateFormat
import java.util.*

private fun time(ms: Long?) = ms?.let { SimpleDateFormat("hh:mm a",Locale.getDefault()).format(Date(it)) } ?: "—"
@Composable fun Agents(feed: Feed,scroll: ScrollState,bounds: MutableMap<String,Rect>,showAgent: (String)->Unit) {
    val agents = feed.agents
    Column(fill.verticalScroll(scroll).padding(bottom=116.dp)) {
        Heading("Agents",agents?.let { list -> "${list.count { it.str("state")=="work" }} working" } ?: "—")
        Column(fill.pad()) {
            if (feed.limits.isNotEmpty()) {
                Limits(feed.limits)
                Space(10)
            }
            if (agents.isNullOrEmpty()) T(if (agents==null) "—" else "No agents")
            val order = listOf("needs","work","idle","done","failed")
            agents.orEmpty().sortedBy { order.indexOf(it.str("state")) }.forEachIndexed { i,a ->
                key(a.str("id")) { AgentCard(a,false,i+1,bounds,showAgent) }
                Space(10)
            }
        }
    }
}
/** How much of each plan is used, as a row of dots. */
@Composable private fun Limits(limits: List<Obj>) {
    val p = palette.current
    val now = clock.current
    Column(fill.arrive(0),Arrangement.spacedBy(8.dp)) {
        for (pair in limits.take(6).chunked(2)) Row(fill,Arrangement.spacedBy(8.dp)) {
            for (l in pair) Column(Modifier.weight(1f).panel(p.card,28).padding(horizontal=16.dp,vertical=13.dp)) {
                val used = l.num("used")
                val part by animateFloatAsState(((used ?: 0.0)/100).toFloat().coerceIn(0f,1f),tween(p.ms(900),easing=css))
                T(l.title(),13,p.dim,lines=1)
                Row(verticalAlignment=Alignment.Bottom) {
                    if (used!=null) Digits(used.whole(),34,p.ink) else Figures(l.used(),34,p.ink)
                    T(if (used!=null) "% used" else "tokens",13,p.dim,500,Modifier.padding(start=4.dp,bottom=3.dp),1)
                }
                Space(6)
                if (used!=null) {
                    Canvas(fill.height(8.dp)) {
                        val n = (size.width/9.dp.toPx()).toInt()
                        val step = size.width/n
                        for (i in 0 until n) {
                            val on = (part*n-i).coerceIn(0f,1f)
                            drawCircle(if (on>0) p.acc else p.chip,3.dp.toPx()*(0.7f+0.3f*on),Offset(step*(i+0.5f),size.height/2))
                        }
                    }
                    Space(6)
                }
                T(l.long("resets_at")?.takeIf { it>now }?.let { "Resets in "+duration(it-now) } ?: if (used==null) "Not counting cached" else "—",13,p.dim,lines=1)
            }
        }
    }
}
@Composable fun Mono(s: String,c: Color,m: Modifier=Modifier,lines: Int=Int.MAX_VALUE,n: Int=13) =
    T(s,n,c,500,m,lines,1.4f,font=FontFamily.Monospace)

@Composable fun AgentCard(a: Obj,small: Boolean,index: Int,bounds: MutableMap<String,Rect>,showAgent: (String)->Unit) {
    val p = palette.current
    val state = a.str("state")
    val need = state=="needs"
    val bg = if (small) p.ink else if (need) p.field else p.card
    val ink = if (small) p.bg else if (need) p.fink else p.ink
    val id = a.str("id") ?: return
    val presses = remember { androidx.compose.foundation.interaction.MutableInteractionSource() }
    val pressed by presses.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed) 0.97f else 1f,tween(p.ms(250),easing=css))
    Row(fill.arrive(index).scale(scale).onGloballyPositioned { bounds[id] = it.boundsInRoot() }
        .panel(bg,if (small) 30 else 32).clickable(presses,null) { showAgent(id) }
        .padding(start=10.dp,end=if (small) 16.dp else 18.dp,top=if (small) 10.dp else 12.dp,bottom=if (small) 10.dp else 12.dp),
        Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
        Orb(if (small || state in listOf("idle","done","failed")) 52 else 74,a.orb(),ink)
        Column(Modifier.weight(1f)) {
            if (!small) T(label(state),14,ink,600)
            T(a.str("title") ?: "—",if (small) 16 else 18,ink,600,lines=2,h=if (small) 1.25f else 1.2f,ls=if (small) 0f else -0.02f)
            val description = when {
                need && a.obj("approval")==null -> "Answer on your laptop"
                small -> "Needs your OK"
                else -> a.str("activity") ?: "—"
            }
            T(description,14,if (small) ink.copy(alpha=0.75f) else if (need) ink else p.dim,lines=2,h=1.4f)
            if (!small) {
                val uses = a.uses()
                if (uses.isNotEmpty()) T(uses.joinToString(" · "),13,if (need) ink else p.dim,500,Modifier.padding(top=3.dp),1)
                val command = a.obj("command")
                if (!need && command!=null) Mono(command.str("text") ?: "—",p.ink,
                    Modifier.padding(top=8.dp).panel(p.chip,12).padding(horizontal=11.dp,vertical=7.dp),1)
            }
        }
        if (small) IconAt(5,ink)
    }
}

@Composable fun Detail(a: Obj,close: ()->Unit) {
    val id = a.str("id") ?: return
    val app = appState.current
    val p = palette.current
    var talking by remember(id) { mutableStateOf(false) }
    DisposableEffect(id,app.feed.sharing=="off") {
        if (app.feed.sharing!="off") app.openTalk(id)
        onDispose { app.closeTalk() }
    }
    val slide by animateFloatAsState(if (talking) 1f else 0f,tween(p.ms(460),easing=CubicBezierEasing(0.2f,0.9f,0.25f,1f)))
    androidx.activity.compose.BackHandler(talking) { talking = false }
    Box(Modifier.fillMaxSize()) {
        if (slide<1f) Box(Modifier.graphicsLayer {
            translationX = -size.width*0.25f*slide
            alpha = 1-slide
        }) { Overview(a,close) { app.buzz(8); talking = true } }
        if (slide>0f) Box(Modifier.fillMaxSize().graphicsLayer { translationX = size.width*(1-slide) }.background(p.bg)) {
            Conversation(a) { talking = false }
        }
    }
}
@Composable private fun Overview(a: Obj,close: ()->Unit,talk: ()->Unit) {
    val p = palette.current
    val app = appState.current
    val state = a.str("state")
    val id = a.str("id")
    val need = state=="needs"
    val bg = if (need) p.field else p.card
    val ink = if (need) p.fink else p.ink
    val now = clock.current
    Column(fill.verticalScroll(rememberScrollState())) {
        Column(fill.clip(RoundedCornerShape(bottomStart=40.dp,bottomEnd=40.dp)).background(bg)
            .padding(start=20.dp,end=20.dp,top=22.dp,bottom=24.dp),horizontalAlignment=Alignment.CenterHorizontally) {
            Box(fill.height(224.dp)) {
                Box(Modifier.size(48.dp).panel(ink,24).clickable(onClick=close),Alignment.Center) { IconAt(6,bg) }
                Box(Modifier.align(Alignment.BottomCenter).arrive(0,true)) { Orb(210,a.orb(),ink) }
            }
            T(a.str("title") ?: "—",28,ink,600,Modifier.arrive(1,true),h=1.1f,ls=-0.03f,center=true)
            Space(6)
            T(label(state)+" in "+(a.str("project") ?: "—"),16,ink,m=Modifier.arrive(2,true),center=true)
        }
        Column(fill.pad()) {
            if (need) {
                Space(12)
                Column(fill.arrive(3,true).panel(p.card,30).padding(18.dp)) {
                    val approval = a.obj("approval")
                    if (approval==null) T("Answer on your laptop",w=600)
                    else {
                        T(approval.str("summary") ?: a.str("activity") ?: "—",w=600)
                        Space(10)
                        Box {
                            T(approval.str("command") ?: "—",15,p.ink,500,fill.panel(p.bg,16).padding(14.dp),h=1.4f,font=FontFamily.Monospace)
                        }
                        Space(14)
                        when {
                            !app.feed.online -> T("Laptop offline")
                            (approval.long("expires_at") ?: 0L)<=now -> T("Request expired")
                            else -> {
                                val cut = !approval.approvable(now)
                                if (cut) T("Incomplete command. Approve on your laptop.")
                                Row(fill,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                                    if (!cut) Hold(approval,Modifier.weight(2f))
                                    Box(Modifier.weight(1f).height(56.dp).panel(p.chip,28).clickable {
                                        app.decide(approval,false)
                                    },Alignment.Center) { T("Deny",w=600) }
                                }
                            }
                        }
                    }
                }
            }
            if (app.feed.sharing!="off") {
                Space(12)
                val latest = app.feed.talk?.takeIf { it.id==id }?.items?.lastOrNull { it.str("who")=="agent" }?.str("text")
                Column(fill.arrive(3,true).panel(p.card,30).clickable(onClick=talk).padding(18.dp)) {
                    Row(fill,Arrangement.SpaceBetween,Alignment.CenterVertically) {
                        T("Conversation",19,w=600)
                        IconAt(5,p.ink)
                    }
                    Space(4)
                    if (latest!=null) T(rich(latest,p),15,p.dim,3)
                    else T(if (app.feed.talk?.items==null) "Opening…" else "Nothing said yet",15,p.dim)
                }
            }
            val command = a.obj("command")
            if (command!=null && !need) {
                Space(10)
                Column(fill.arrive(4,true).panel(p.card,30).padding(18.dp)) {
                    Row(fill,Arrangement.SpaceBetween) {
                        T(command.str("note") ?: "Running",w=600,lines=1,m=Modifier.weight(1f))
                        T(duration(command.long("since")?.let { now-it }),15,p.dim)
                    }
                    Space(10)
                    Mono(command.str("text") ?: "—",p.ink,fill.panel(p.bg,16).padding(14.dp),8,14)
                    command.long("others")?.takeIf { it>0 }?.let {
                        Space(8)
                        T(if (it==1L) "And 1 more command" else "And $it more commands",14,p.dim)
                    }
                }
            }
            Space(10)
            val uses = a.uses()
            if (uses.isNotEmpty()) {
                FlowRow(fill.arrive(5,true),Arrangement.spacedBy(8.dp),Arrangement.spacedBy(8.dp)) {
                    for (u in uses) T(u,15,p.ink,500,Modifier.panel(p.card,22).padding(horizontal=16.dp,vertical=11.dp),1)
                }
                Space(10)
            }
            val tokens = a.long("tokens")
            val facts = listOf(a.elapsed(now).replace(" ",""),if (tokens!=null && tokens>=1000) "${tokens/1000}k" else tokens.whole(),a.long("subagents").whole())
            Row(fill,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                listOf("running","tokens","subagents").forEachIndexed { i,name ->
                    Column(Modifier.weight(1f).arrive(4+i,true).panel(p.card,24).padding(horizontal=12.dp,vertical=14.dp)) {
                        Figures(facts[i],27,p.ink,h=1.1f)
                        T(name,13,p.dim,lines=1)
                    }
                }
            }
            if (Build.VERSION.SDK_INT>=36 && !app.demo && id!=null) {
                Space(12)
                app.revision
                val pinned = app.prefs.getString("pin",null)==id
                Chip(if (pinned) "Unpin agent" else "Pin agent",pinned) {
                    app.set("pin",if (pinned) null else id)
                    app.signals.refresh(true)
                }
                if (pinned && !app.sys<android.app.NotificationManager>().canPostPromotedNotifications())
                    T("Live updates unavailable. Check notification settings.",14,p.dim)
            }
            Space(24)
            T("What it’s been doing",19,w=600)
            Space(10)
            val log = a.list("log")
            if (log==null) T("—")
            log.orEmpty().forEachIndexed { i,l ->
                Row(fill.arrive(7+i,true).background(p.chip).padding(top=1.dp).background(p.bg).padding(vertical=11.dp)) {
                    val date = l.long("at")
                    T(if (date!=null && now-date<60000) "Now" else duration(date?.let { now-it }),15,p.dim,m=Modifier.width(62.dp))
                    T(l.str("text") ?: "—",15)
                }
            }
            Space(40)
        }
    }
}
@Composable private fun Hold(request: Obj,m: Modifier) {
    val p = palette.current
    val activity = requireNotNull(androidx.activity.compose.LocalActivity.current as? MainActivity)
    val progress = remember(request) { mutableFloatStateOf(0f) }
    var held by remember(request) { mutableStateOf(false) }
    val animate by rememberUpdatedState(p.speed>0)
    Box(m.height(56.dp).panel(p.ink,28).drawBehind {
        if (animate) drawRect(p.field,size=Size(size.width*progress.floatValue,size.height))
    }.pointerInput(request) {
        awaitEachGesture {
            val down = awaitFirstDown()
            down.consume()
            held = true
            val start = android.os.SystemClock.uptimeMillis()
            try {
                val complete = withTimeoutOrNull(900) {
                    while (true) {
                        val changes = awaitPointerEvent().changes
                        val e = changes.first()
                        if (changes.size>1 || !e.pressed || e.isConsumed || e.position.x !in 0f..size.width.toFloat() ||
                            e.position.y !in 0f..size.height.toFloat()) break
                        e.consume()
                    }
                    false
                }
                if (complete==null && android.os.SystemClock.uptimeMillis()-start>=900 && currentEvent.changes.any { it.pressed }) {
                    activity.buzz(25)
                    activity.authenticate(request)
                }
            } finally {
                held = false
                progress.floatValue = 0f
            }
        }
    },Alignment.Center) {
        LaunchedEffect(held,animate) {
            if (held && animate) {
                val start = withFrameNanos { it }
                while (progress.floatValue<1f) withFrameNanos { progress.floatValue = ((it-start)/900000000f).coerceIn(0f,1f) }
            }
        }
        T("Hold to approve",16,if (held && animate) p.fink else p.bg,600,center=true)
    }
}
@Composable fun Processes(feed: Feed) {
    val p = palette.current
    var mem by remember { mutableStateOf(false) }
    val key = if (mem) "mem" else "cpu"
    val items = feed.procs.orEmpty().filter { it.num(key)!=null }
        .sortedByDescending { it.num(key) }.distinctBy { it.str("name") }.take(15)
    val peak = items.firstOrNull().num(key)
    val s = feed.stats
    val spec = tween<IntOffset>(p.ms(520),easing=springCurve)
    LazyColumn(Modifier.fillMaxSize(),contentPadding=PaddingValues(bottom=116.dp)) {
        item {
            Heading("Running",if (mem) s.num("mem_used")?.div(1e9).one()+" of "+s.num("mem_total")?.div(1e9).whole()+" GB"
                else s.num("cpu").whole()+"% CPU in use")
            Row(fill.pad().arrive(1),Arrangement.spacedBy(8.dp)) {
                Chip("By CPU",!mem) { mem=false }
                Chip("By memory",mem) { mem=true }
            }
            Space(14)
            if (items.isEmpty()) T(if (feed.procs==null) "—" else "No active processes",m=Modifier.pad())
        }
        itemsIndexed(items,key={ _,pr -> pr.str("name") ?: "—" }) { i,pr ->
            val n = pr.num(key)
            val bar by animateFloatAsState(if (peak!=null && peak>0 && n!=null) (n/peak*0.7).toFloat() else 0f,
                tween(p.ms(900),easing=CubicBezierEasing(0.2f,0.9f,0.3f,1f)))
            val first = i==0
            val text = if (first) p.fink else p.ink
            Box(fill.animateItem(fadeInSpec=null,placementSpec=spec,fadeOutSpec=null).pad().padding(bottom=7.dp)
                .height(60.dp).arrive(i+2).panel(if (first) p.chip else p.card,24).drawBehind {
                    drawRect(if (first) p.field else p.chip,size=Size(size.width*bar,size.height))
                }.padding(horizontal=18.dp)) {
                Row(Modifier.fillMaxSize(),verticalAlignment=Alignment.CenterVertically) {
                    Column(Modifier.weight(1f)) {
                        T(pr.str("name") ?: "—",16,text,500,lines=1,h=1.2f)
                        T(pr.str("detail") ?: pr.long("count")?.let { "$it processes" } ?: "—",13,text.copy(alpha=0.75f),lines=1)
                    }
                    Figures(when {
                        n==null -> "—"
                        mem -> (n/1e9).one()+" GB"
                        else -> n.one()+"%"
                    },26,p.ink)
                }
            }
        }
    }
}
@Composable fun Day(day: Obj?) {
    val p = palette.current
    val app = appState.current
    var sel by remember { mutableIntStateOf(if (app.demo) 37 else 47) }
    val values = day.samples("cpu")
    val start = day.long("start")
    val step = day.long("step_ms")
    fun at(i: Int) = if (start==null || step==null) null else start+i*step
    val runs = day.list("runs")
    val active = List(48) { i ->
        val t = at(i)
        runs?.firstOrNull { r -> t!=null && (r.long("start") ?: Long.MAX_VALUE)<=t && (r.long("end") ?: Long.MAX_VALUE)>t }
    }
    val dots = remember { Dots() }
    fun change(i: Int) {
        if (sel!=i) {
            sel = i
            app.buzz(4)
        }
    }
    Heading("Last 24 hours")
    Column(fill.pad()) {
        Column(fill.arrive(1).panel(p.field,36).padding(horizontal=20.dp,vertical=18.dp)) {
            T(time(at(sel)),16,p.fink)
            val v = values.getOrNull(sel)
            Figures(if (v==null) "—" else v.whole()+"%",76,p.fink,-0.07f,0.95f)
            val run = active[sel]
            T(when {
                runs==null || v==null -> "—"
                run!=null -> "CPU, while “"+(run.str("title") ?: "—")+"” was running"
                else -> "CPU, with no agents running"
            },16,p.fink,500,Modifier.heightIn(min=48.dp))
        }
        Space(12)
        Column(fill.arrive(2).panel(p.card,36).padding(start=16.dp,end=16.dp,top=18.dp,bottom=12.dp)) {
            Canvas(fill.height(270.dp).semantics {
                progressBarRangeInfo = ProgressBarRangeInfo(sel.toFloat(),0f..47f,46)
                setProgress { change(it.roundToInt().coerceIn(0,47)); true }
            }.pointerInput(Unit) {
                awaitEachGesture {
                    val first = awaitFirstDown()
                    change(floor(first.position.x/size.width*48).toInt().coerceIn(0,47))
                    drag(first.id) { change(floor(it.position.x/size.width*48).toInt().coerceIn(0,47)) }
                }
            }) {
                val g = drawContext.canvas.nativeCanvas
                g.save()
                g.scale(density,density)
                dots.shape = p.shape
                val s = size.width/density/48.0
                val rows = floor(246/s).toInt()
                for (c in 0..47) {
                    val v = values.getOrNull(c)?.div(100)
                    val run = active[c]!=null
                    val color = if (c==sel || !run) p.ink else p.acc
                    val lens = 1+0.35*exp(-(c-sel)*(c-sel)/5.0)
                    if (v!=null) for (j in 0 until rows) {
                        val on = v*rows>j
                        dots.point(dots.high,(c+0.5)*s,246-(j+0.5)*s,s*(if (on) 0.4 else 0.14)*lens)
                        dots.paint.color = color.toArgb()
                        dots.paint.alpha = when {
                            c==sel || on && run -> 255
                            on -> 140
                            else -> 36
                        }
                        g.drawPath(dots.high,dots.paint)
                        dots.high.rewind()
                    }
                    if (run) {
                        dots.paint.color = p.acc.toArgb()
                        g.drawRect((c*s).toFloat(),260f,((c+1)*s+0.5).toFloat(),268f,dots.paint)
                    }
                }
                g.restore()
            }
            Space(6)
            Row(fill,Arrangement.SpaceBetween) {
                for (i in listOf(0,16,32,47)) T(if (i==47 && at(i)!=null) "Now" else time(at(i)),13,p.dim)
            }
        }
    }
}
