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
    val app = appState.current
    val p = palette.current
    val agents = feed.agents
    var only by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf("") }
    val needs = agents.orEmpty().count { it.str("state")=="needs" }
    val working = agents.orEmpty().count { it.str("state")=="work" }
    Column(fill.verticalScroll(scroll).padding(bottom=116.dp)) {
        Heading("Agents",if (agents==null || !feed.online) "" else if (needs>0) "$needs waiting for you" else if (working>0) "$working working" else "None working")
        Column(fill.pad()) {
            LinkNote(feed)
            for ((tool,_) in tools) { PlanCard(feed,tool); Space(8) }
            Space(4)
            if (agents==null) {
                val stage = feed.stage(clock.current)
                Waiting(if (stage==Stage.Live) "Looking for sessions" else "Your sessions go here",
                    if (stage==Stage.Live) "Asking Claude and Codex what is open. This can take a few seconds." else "They show up once your laptop answers.",stage!=Stage.Offline)
                return@Column
            }
            if (agents.isEmpty()) {
                Waiting("No sessions open","Start Claude or Codex on your laptop and it appears here within a few seconds.",false)
                return@Column
            }
            // All four fit, so nothing here scrolls sideways and a swipe always turns the page.
            Row(fill,Arrangement.spacedBy(8.dp)) {
                for ((key,name,w) in listOf(Triple("","All",0.7f),Triple("needs","Needs you",1.35f),Triple("claude","Claude",1f),Triple("codex","Codex",1f))) {
                    val on = only==key
                    val bg by animateColorAsState(if (on) p.field else p.chip,tween(p.ms(220)))
                    Box(Modifier.weight(w).height(44.dp).panel(bg,22).clickable { app.buzz(8); only = key }
                        .semantics { selected = on; role = Role.RadioButton },Alignment.Center) { T(name,14,if (on) p.fink else p.ink,500,lines=1) }
                }
            }
            Space(10)
            val order = listOf("needs","work","idle","done","failed")
            val shown = agents.filter { only=="" || it.str("state")==only || (it.str("tool") ?: "claude")==only }
                .sortedWith(compareBy<Obj> { order.indexOf(it.str("state")) }.thenByDescending { it.long("updated_at") ?: 0 }.thenBy { it.str("id") })
            if (shown.isEmpty()) {
                T(if (only=="needs") "Nothing is waiting for you." else "No ${toolName(only)} sessions open.",16,p.dim,m=Modifier.padding(vertical=12.dp))
                Chip("Show all") { only = "" }
            }
            shown.forEachIndexed { i,a ->
                key(a.str("id")) { AgentCard(a,false,i+1,bounds,showAgent) }
                Space(10)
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
            if (!small) Row(horizontalArrangement=Arrangement.spacedBy(6.dp),verticalAlignment=Alignment.CenterVertically) {
                T(label(state),14,ink,600)
                if (need) T(toolName(a.str("tool") ?: "claude"),14,ink) else { Mark(a.str("tool") ?: "claude",13,ink); T(toolName(a.str("tool") ?: "claude"),14,p.dim) }
            }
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
                            approval.str("id") in app.pending -> T("Sent. Waiting for your laptop to confirm.",15,p.dim)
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
                    else T(if (!app.feed.online) "Shown once your laptop answers" else if (app.feed.talk?.gone==true) "No messages to read yet" else if (app.feed.talk?.items==null) "Opening the conversation" else "Nothing said yet",15,p.dim)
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
            if (log.isNullOrEmpty()) T("Nothing noted yet",15,p.dim)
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
@Composable fun Processes(feed: Feed,list: androidx.compose.foundation.lazy.LazyListState=rememberLazyListState()) {
    val p = palette.current
    var mem by remember { mutableStateOf(false) }
    val key = if (mem) "mem" else "cpu"
    // The first reading has no CPU figure yet: that takes two. The names are known, so show them.
    val measuring = !mem && !feed.procs.isNullOrEmpty() && feed.procs.none { it.num("cpu")!=null }
    val items = feed.procs.orEmpty().filter { measuring || it.num(key)!=null }
        .sortedByDescending { it.num(if (measuring) "mem" else key) ?: 0.0 }.distinctBy { it.str("name") }.take(15)
    val peak = items.firstOrNull().num(key)
    val s = feed.stats
    val spec = tween<IntOffset>(p.ms(320),easing=calm)
    LazyColumn(Modifier.fillMaxSize(),list,contentPadding=PaddingValues(bottom=116.dp)) {
        item {
            Heading("Running",when {
                !feed.online -> ""
                mem -> s.num("mem_used")?.let { used -> (used/1e9).one()+(s.num("mem_total")?.let { " of "+(it/1e9).whole() } ?: "")+" GB" }
                else -> s.num("cpu")?.let { it.whole()+"% CPU in use" }
            }.orEmpty())
            Box(Modifier.pad()) { LinkNote(feed) }
            Row(fill.pad().arrive(1),Arrangement.spacedBy(8.dp)) {
                Chip("By CPU",!mem) { mem=false }
                Chip("By memory",mem) { mem=true }
            }
            Space(14)
            val stage = feed.stage(clock.current)
            if (feed.procs==null) Waiting(if (stage==Stage.Live) "Measuring what is running" else "Running programs go here",
                if (stage==Stage.Live) "Two quick samples are needed to work out CPU use." else "The list is live only, so nothing is kept from last time.",stage!=Stage.Offline,Modifier.pad())
            else if (items.isEmpty()) Waiting("Nothing to list","Your laptop reported no programs.",false,Modifier.pad())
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
                        T(if (measuring) "Measuring CPU" else pr.str("detail") ?: pr.long("count")?.let { "$it processes" } ?: "",13,text.copy(alpha=0.75f),lines=1)
                    }
                    Figures(when {
                        n==null -> ""
                        mem -> (n/1e9).one()+" GB"
                        else -> n.one()+"%"
                    },26,p.ink)
                }
            }
        }
    }
}
