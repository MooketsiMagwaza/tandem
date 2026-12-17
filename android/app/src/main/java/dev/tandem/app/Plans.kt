package dev.tandem.app

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*

val tools = listOf("claude" to "Claude","codex" to "Codex")
fun toolName(tool: String?) = tools.firstOrNull { it.first==tool }?.second ?: tool?.replaceFirstChar(Char::uppercase) ?: "Agent"
/** The tool's own mark, unchanged. Codex's is one colour by design and follows the ink. */
@Composable internal fun Mark(tool: String?,w: Int,ink: Color=palette.current.ink) = when (tool) {
    "claude" -> Image(painterResource(R.drawable.claude),null,Modifier.size(w.dp))
    "codex" -> Image(painterResource(R.drawable.codex),null,Modifier.size(w.dp),colorFilter=ColorFilter.tint(ink))
    else -> Box(Modifier.size(w.dp))
}
/** A row of dots that fills once, and from then on moves only from the old figure to the new one. */
@Composable internal fun Meter(key: String,used: Double?,on: Color=palette.current.acc,off: Color=palette.current.chip,m: Modifier=Modifier) {
    val app = appState.current
    val p = palette.current
    val goal = ((used ?: 0.0)/100).toFloat().coerceIn(0f,1f)
    val part = remember(key) { Animatable(if (p.speed==0.0) goal else app.meters[key] ?: 0f) }
    LaunchedEffect(key,goal) {
        app.meters[key] = goal
        if (p.speed==0.0) part.snapTo(goal) else part.animateTo(goal,tween(if (part.value==0f) 700 else 260,easing=calm))
    }
    Canvas(m.fillMaxWidth().height(9.dp)) {
        val n = (size.width/9.dp.toPx()).toInt().coerceAtLeast(1)
        val step = size.width/n
        for (i in 0 until n) {
            // Any use at all lights the first dot a little: an empty row means nothing was used.
            val lit = (part.value*n-i).coerceIn(0f,1f)
            val at = Offset(step*(i+0.5f),size.height/2)
            drawCircle(off,2.4.dp.toPx(),at)
            if (lit>0) drawCircle(on,3.5.dp.toPx()*(0.55f+0.45f*lit),at)
        }
    }
}
/** One plan: its mark, and each window with its share, a row of dots and when it starts again. */
@Composable internal fun PlanCard(feed: Feed,tool: String) {
    val p = palette.current
    val now = clock.current
    val stage = feed.stage(now)
    val known = feed.tools.obj(tool)
    val reports = feed.shares(tool,now)
    val none = reports.all { (_,w) -> w.all { it.used==null && it.note=="No report yet" } }
    val pending = feed.tools==null && feed.limits.isEmpty()
    Column(fill.panel(p.card,32).padding(18.dp)) {
        Row(verticalAlignment=Alignment.CenterVertically) {
            Mark(tool,28)
            Spacer(Modifier.width(12.dp))
            T(toolName(tool),20,p.ink,600,Modifier.weight(1f),1,1.2f,-0.02f)
            val plan = feed.limits.firstOrNull { it.str("tool")==tool && it.str("plan")!=null }.str("plan")
            val old = feed.reported(tool,now)
            T(if (old!=null) "As of "+ago(old) else plan.orEmpty(),13,p.dim,500,lines=1)
        }
        Space(14)
        when {
            pending -> {
                Lattice(fill.height(27.dp),p.ink,stage!=Stage.Offline)
                Space(10)
                T(if (stage==Stage.Live) "Checking how much is used" else "Shown once your laptop answers",14,p.dim)
            }
            none -> T(if (known.flag("installed")==false) "${toolName(tool)} isn’t installed on your laptop."
                else "No report yet. It shows up after you use ${toolName(tool)}.",15,p.dim)
            else -> reports.forEachIndexed { n,(account,windows) ->
                if (n>0) Space(18)
                if (reports.size>1) { T(account ?: "Account ${n+1}",14,p.dim,600,lines=1); Space(6) }
                Row(fill,Arrangement.spacedBy(18.dp)) {
                    for (w in windows) Column(Modifier.weight(1f).semantics(mergeDescendants=true) {}) {
                        Row(verticalAlignment=Alignment.Bottom) {
                            T(w.name,14,p.ink,500,Modifier.weight(1f),1)
                            T(w.line,if (w.used!=null) 20 else 15,p.ink,600,lines=1,h=1.2f,ls=-0.02f)
                        }
                        Space(6)
                        Meter("$tool/$account/${w.name}",w.used)
                        Space(6)
                        T(w.note,13,p.dim,lines=2,h=1.35f)
                    }
                }
            }
        }
    }
}
/** The same two plans, small enough for Home. */
@Composable internal fun UsageTile(t: Tile,feed: Feed) {
    val p = palette.current
    val now = clock.current
    Column(Modifier.fillMaxSize().panel(p.card,30).padding(horizontal=18.dp,vertical=14.dp),Arrangement.SpaceEvenly) {
        for ((tool,name) in tools) {
            // The account in use is the one with the newest report.
            val busy = feed.limits.filter { it.str("tool")==tool }.maxByOrNull { it.long("at") ?: 0 }.str("account")
            val windows = feed.shares(tool,now).let { all -> all.firstOrNull { it.first==busy } ?: all.first() }.second
            Row(verticalAlignment=Alignment.CenterVertically) {
                Mark(tool,if (t.h>2) 26 else 22)
                Spacer(Modifier.width(14.dp))
                if (windows.all { it.used==null }) T(when {
                    feed.tools==null && feed.limits.isEmpty() -> if (feed.online) "Checking" else "No reading yet"
                    windows.any { it.line.endsWith("tokens") } -> windows.first().let { it.line+", "+it.name.lowercase() }
                    else -> "No report from $name yet"
                },14,p.dim,lines=2)
                else for ((i,w) in windows.withIndex()) {
                    if (i>0) Spacer(Modifier.width(14.dp))
                    Column(Modifier.weight(1f).semantics(mergeDescendants=true) { contentDescription = "$name, ${w.name}: ${w.line}" }) {
                        Row(verticalAlignment=Alignment.Bottom) {
                            T(if (i==0) "5 h" else "Week",13,p.dim,500,Modifier.weight(1f),1)
                            T(w.line,15,p.ink,600,lines=1)
                        }
                        Space(3)
                        Meter("tile/$tool/$busy/${w.name}",w.used)
                        if (t.h>2) { Space(4); T(w.note,12,p.dim,lines=1) }
                    }
                }
            }
        }
    }
}
