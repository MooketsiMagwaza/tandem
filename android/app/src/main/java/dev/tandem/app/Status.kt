package dev.tandem.app

import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import kotlin.math.*
import kotlinx.serialization.json.*

/** How things stand with the laptop. Every screen words itself from this, so they never disagree. */
enum class Stage { Live, Connecting, Offline }
/** A lost link gets this long to come back before it is called offline. */
const val PATIENCE = 15000L
fun Feed.stage(now: Long) = when {
    online -> Stage.Live
    refused || removed -> Stage.Offline
    lost==null || now-lost<PATIENCE -> Stage.Connecting
    else -> Stage.Offline
}
fun ago(ms: Long) = if (ms<60000) "just now" else duration(ms)+" ago"
/** One line about the link, for the top of a screen. */
fun Feed.status(now: Long,name: String) = when (stage(now)) {
    Stage.Live -> "$name, live"
    Stage.Connecting -> if (seen==null) "Connecting to $name" else "Reconnecting to $name"
    Stage.Offline -> trouble(name)
}
/** Why there is no link. Offline is only said when nothing answers. */
fun Feed.trouble(name: String) = when {
    removed -> "$name removed this phone"
    refused -> "$name doesn’t accept this phone"
    else -> "$name is offline"
}
/** What to say where [what] will be. */
fun Feed.waiting(now: Long,what: String,name: String) = when (stage(now)) {
    Stage.Live -> "Connected. Waiting for $what."
    Stage.Connecting -> "Connecting to $name"
    Stage.Offline -> trouble(name)
}

/**
 * The readings to show before the laptop answers. Numbers only: names of programs, conversations, commands
 * and notifications are never written down.
 */
fun Feed.snapshot(): Obj? = if (stats==null || demo) null else buildJsonObject {
    put("at",seen)
    put("laptop",JsonObject(laptop.orEmpty().filterKeys { it in listOf("name","threads","mem_total","disk_total") }))
    put("stats",stats)
    put("limits",JsonArray(limits))
    tools?.let { put("tools",JsonObject(it.mapValues { (_,v) -> JsonObject((v as? Obj).orEmpty().filterKeys { k -> k=="installed" }) })) }
    put("history",JsonArray(history.map { row -> JsonArray(row.map { v -> JsonPrimitive(v?.let { n -> (n*1000).roundToInt()/1000.0 }) }) }))
}
fun restore(raw: String?,now: Long): Feed? {
    val m = parse(raw ?: return null) ?: return null
    val at = m.long("at")?.takeIf { now-it in 0..86400000L } ?: return null
    val rows = (m["history"] as? JsonArray)?.map { row -> (row as? JsonArray).orEmpty().map { (it as? JsonPrimitive)?.doubleOrNull } }
    return Feed(laptop=m.obj("laptop"),stats=m.obj("stats"),seen=at,limits=m.list("limits").orEmpty(),tools=m.obj("tools"),
        history=rows?.takeIf { it.size==6 } ?: List(6) { emptyList() })
}

@Composable internal fun laptopName(): String {
    val app = appState.current
    app.revision
    return app.feed.laptop.str("name") ?: app.prefs.getString("name",null) ?: "your laptop"
}
/** A field of small dots with a slow light passing over it: something is on its way. It never looks like a reading. */
@Composable internal fun Lattice(m: Modifier,ink: Color,moving: Boolean=true) {
    val p = palette.current
    val run = moving && p.speed>0
    val t = if (run) rememberInfiniteTransition().animateFloat(-0.3f,1.3f,infiniteRepeatable(tween(1700,easing=LinearEasing))) else null
    Canvas(m) {
        val step = 9.dp.toPx()
        val cols = (size.width/step).toInt()
        val rows = (size.height/step).toInt()
        val left = (size.width-(cols-1)*step)/2
        val top = (size.height-(rows-1)*step)/2
        val at = t?.value
        for (r in 0 until rows) for (c in 0 until cols) {
            val d = if (at==null) 1f else (c+r*0.6f)/(cols+rows*0.6f)-at
            val k = if (at==null) 0f else exp(-d*d*42)
            drawCircle(ink,(1.1f+1.3f*k).dp.toPx(),Offset(left+c*step,top+r*step),0.2f+0.5f*k)
        }
    }
}
/** Stands where data will be: says what is missing, why, and what can be done about it. */
@Composable internal fun Waiting(title: String,note: String?=null,moving: Boolean=true,m: Modifier=Modifier,action: Pair<String,()->Unit>?=null) {
    val p = palette.current
    Column(m.fillMaxWidth().panel(p.card,32).semantics(mergeDescendants=action==null) { liveRegion = LiveRegionMode.Polite }.padding(20.dp)) {
        Lattice(fill.height(63.dp),p.ink,moving)
        Space(14)
        T(title,18,p.ink,600,h=1.25f,ls=-0.02f)
        note?.let { Space(4); T(it,15,p.dim) }
        action?.let { (name,act) -> Space(14); Chip(name,true,act) }
    }
}
/** On top of a page whose numbers are not live: why, how old they are, and a way to try again. */
@Composable internal fun LinkNote(feed: Feed) {
    val app = appState.current
    val p = palette.current
    val now = clock.current
    val stage = feed.stage(now)
    if (stage==Stage.Live) return
    val name = laptopName()
    Row(fill.padding(bottom=10.dp).heightIn(min=64.dp).panel(p.card,26).padding(start=18.dp,end=10.dp,top=8.dp,bottom=8.dp),
        Arrangement.spacedBy(12.dp),Alignment.CenterVertically) {
        Column(Modifier.weight(1f).semantics { liveRegion = LiveRegionMode.Polite }) {
            T(feed.status(now,name).replaceFirstChar(Char::uppercase),15,p.ink,600,lines=2,h=1.3f)
            T(when {
                feed.removed -> "Unpair in Look, then pair again"
                feed.refused -> "Check this phone’s pairing on the host."
                stage==Stage.Offline && !app.demo -> app.connectionStatus().hint
                else -> feed.seen?.let { "Last readings "+ago(now-it) } ?: "This takes a moment"
            },14,p.dim,lines=3,h=1.35f)
        }
        if (feed.removed) Unit
        else if (stage==Stage.Offline) Chip("Retry") { app.buzz(8); app.retryNow() }
        else Lattice(Modifier.size(45.dp,27.dp),p.ink)
    }
}
