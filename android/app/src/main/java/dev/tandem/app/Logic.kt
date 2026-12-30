package dev.tandem.app

import java.net.Inet6Address
import java.net.InetAddress
import java.net.URI
import java.net.URLDecoder
import java.util.Locale
import kotlinx.serialization.json.*
import kotlin.math.*

private val dns = Regex("([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+ts\\.net")
fun allowed(raw: String): Boolean {
    if (raw.any { it.code>127 }) return false
    val host = raw.lowercase(Locale.ROOT)
    if (host == "localhost" || host.length <= 253 && dns.matches(host)) return true
    if (':' in host) {
        if (!host.matches(Regex("[0-9a-f:]+"))) return false
        val ip = runCatching { InetAddress.getByName(host) }.getOrNull() as? Inet6Address ?: return false
        return ip.isLoopbackAddress || ip.address.take(6) == listOf(-3,122,17,92,-95,-32).map { it.toByte() }
    }
    val parts = host.split('.')
    if (parts.size != 4 || parts.any { it.toIntOrNull()?.let { n -> n in 0..255 && n.toString()==it } != true }) return false
    return parts[0] == "127" || parts[0] == "100" && parts[1].toInt() in 64..127
}

fun code(raw: String) = raw.trim().uppercase(Locale.ROOT)
    .takeIf { Regex("[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}(-?[ABCDEFGHJKMNPQRSTVWXYZ23456789]{4}){2}").matches(it) }
    ?.replace("-", "")

fun scan(raw: String): Pair<String,String>? = runCatching {
    val uri = URI(raw)
    require(uri.scheme == "tandem" && uri.rawAuthority == "pair" && uri.path.isEmpty())
    val pairs = uri.rawQuery.split('&')
    require(pairs.map { it.substringBefore('=') }.distinct().size==pairs.size && uri.fragment==null)
    val fields = pairs.associate {
        it.substringBefore('=') to URLDecoder.decode(it.substringAfter('='), "UTF-8")
    }
    require(fields["port"] == "8737")
    fields.getValue("host").also { require(allowed(it)) } to requireNotNull(code(fields.getValue("code")))
}.getOrNull()

typealias Obj = JsonObject
fun Obj?.str(key: String) = (this?.get(key) as? JsonPrimitive)?.takeIf { it.isString }?.content
fun Obj?.num(key: String) = (this?.get(key) as? JsonPrimitive)?.takeUnless { it.isString }?.doubleOrNull?.takeIf { it.isFinite() }
fun Obj?.long(key: String) = (this?.get(key) as? JsonPrimitive)?.takeUnless { it.isString }?.longOrNull
fun Obj?.flag(key: String) = (this?.get(key) as? JsonPrimitive)?.takeUnless { it.isString }?.booleanOrNull
fun Obj?.obj(key: String) = this?.get(key) as? Obj
fun Obj?.list(key: String) = (this?.get(key) as? JsonArray)?.filterIsInstance<Obj>()
fun Obj?.samples(key: String) = (this?.get(key) as? JsonArray)?.map {
    (it as? JsonPrimitive)?.takeUnless { p -> p.isString }?.doubleOrNull?.takeIf { n -> n.isFinite() }
}.orEmpty()
fun parse(raw: String): Obj? {
    if (raw.length > 262144 || raw.toByteArray().size > 262144) return null
    return runCatching { Json.parseToJsonElement(raw) as? Obj }.getOrNull()
}
fun frame(type: String, body: JsonObjectBuilder.() -> Unit = {}) = buildJsonObject {
    put("type", type)
    body()
}
data class Feed(
    val laptop: Obj? = null, val stats: Obj? = null, val agents: List<Obj>? = null,
    val procs: List<Obj>? = null, val day: Obj? = null, val seen: Long? = null,
    val online: Boolean = false, val demo: Boolean = false,
    val history: List<List<Double?>> = List(6) { emptyList() },
    val limits: List<Obj> = emptyList(), val rates: Obj? = null,
    /** What the laptop lets a phone do with conversations: off, read or reply. */
    val sharing: String = "read", val talk: Talk? = null,
    /** Whether this phone may open a terminal: off, asking or on. */
    val terminal: Obj? = null,
    /** The terminals kept on the laptop, and where a new one can start. Null until it has said. */
    val sessions: Obj? = null,
    /** What the laptop lets a phone do, what it plays, and how loud. */
    val can: Obj? = null, val playing: Obj? = null, val controls: Obj? = null,
    /** What is known about each coding tool, even before it reports any use. */
    val tools: Obj? = null,
    /** When the link was lost, or when trying began. Null means trying has only just begun. */
    val lost: Long? = null,
    /** Whether the laptop has said what it plays. Silence is not the same as nothing playing. */
    val heard: Boolean = false,
    /** The laptop answers, but does not take the saved pairing. That can pass, so it is tried again. */
    val refused: Boolean = false,
    /** Somebody removed this phone on the laptop. That does not pass. */
    val removed: Boolean = false
) {
    fun update(msg: Obj, now: Long): Feed = when (msg.str("type")) {
        "welcome" -> if (msg.long("protocol") == 1L) copy(laptop = msg.obj("laptop"), online = true, lost = null, refused = false, removed = false,
            seen = now, demo = msg.flag("demo") == true) else this
        "stats" -> {
            val s = msg.obj("stats")
            copy(stats = s, seen = now, history = List(6) { (history[it] + s.level(it)).takeLast(48) })
        }
        "agents" -> copy(agents = msg.list("agents")?.filter { it.str("id") != null }?.distinctBy { it.str("id") },
            limits = msg.list("limits").orEmpty(), tools = msg.obj("tools"))
        "terminal" -> copy(terminal = msg, sessions = sessions.takeIf { msg.str("state") == "on" })
        "sessions" -> copy(sessions = msg)
        "capabilities" -> copy(can = msg.obj("features"))
        "media" -> if (msg.str("source") == "laptop") copy(playing = msg.obj("media"), heard = true) else this
        "controls" -> if (msg.str("source") == "laptop") copy(controls = msg) else this
        "rates" -> copy(rates = msg.obj("rates"))
        // Titles can be the start of a conversation, so the ones already here go too, and the open conversation with them.
        "sharing" -> (msg.str("agents") ?: "off").let { how -> copy(sharing = how, day = if (how == "off") day?.untitled() else day, talk = talk.takeIf { how != "off" }) }
        "thread" -> if (talk == null || msg.str("id") != talk.id) this else copy(talk = talk.add(msg))
        "procs" -> copy(procs = msg.list("procs"))
        "history" -> copy(day = if (sharing == "off") msg.untitled() else msg)
        "decided" -> copy(agents = agents?.map {
            if (msg.str("approval_id") != null && it.obj("approval").str("id") == msg.str("approval_id"))
                JsonObject(it - "approval") else it
        })
        else -> this
    }
}
/** The conversation that is open. [items] is null until the laptop has sent it. */
data class Talk(val id: String, val items: List<Obj>? = null, val more: Boolean = false, val gone: Boolean = false) {
    fun add(msg: Obj): Talk {
        val fresh = msg.list("items").orEmpty()
        val reset = msg.flag("reset") == true
        val all = if (reset) fresh else items.orEmpty() + fresh
        return copy(gone = msg.flag("gone") == true, items = all.takeLast(400), more = if (reset) msg.flag("more") == true else more || all.size > 400)
    }
}
/** Pieces of a message: `code`, **bold**, fenced blocks and plain text. */
fun pieces(text: String): List<Pair<Char,String>> = buildList {
    val blocks = text.split(Regex("(?m)^```.*$"))
    blocks.forEachIndexed { i,b ->
        if (i%2==1) add('#' to b.trim('\n'))
        else {
            var s = b
            if (i>0) s = s.trimStart()
            if (i<blocks.lastIndex) s = s.trimEnd()
            var at = 0
            for (m in Regex("`([^`\n]+)`|\\*\\*([^*\n]+)\\*\\*").findAll(s)) {
                if (m.range.first>at) add(' ' to s.substring(at,m.range.first))
                add(if (m.value[0]=='`') '`' to m.groupValues[1] else '*' to m.groupValues[2])
                at = m.range.last+1
            }
            if (at<s.length) add(' ' to s.substring(at))
        }
    }
}
fun size(bytes: Long) = if (bytes>=1000000000) (bytes/1e9).one()+" GB" else "${bytes/1000000} MB"
fun thousands(n: Long) = when {
    n>=1000000 -> (n/1e6).one()+"M"
    n>=1000 -> "${n/1000}k"
    else -> n.toString()
}
/** What an agent takes up right now, in a few words. */
fun Obj.uses(): List<String> {
    val context = long("context")
    val window = long("window")?.takeIf { it>0 }
    return listOfNotNull(long("mem")?.let(::size),num("cpu")?.let { it.whole()+"% CPU" },
        context?.let { if (window!=null) (it*100.0/window).whole()+"% context" else thousands(it)+" context" })
}
val names = listOf("Battery","CPU","Memory","Temp","Network","Disk","Playing","Plan usage","Files","Clipboard","Lock laptop")
val units = listOf("%","%","%","°","MB/s","%")
fun Obj?.fraction(prefix: String): Double? {
    val total = num(prefix+"_total")?.takeIf { it > 0 } ?: return null
    return num(prefix+"_used")?.div(total)
}
fun Obj?.level(i: Int): Double? = when (i) {
    0 -> obj("battery").num("level")?.div(100)
    1 -> num("cpu")?.div(100)
    2 -> fraction("mem")
    3 -> num("temp")?.let { (it-30)/70 }
    4 -> num("net_down")?.div(12e6)
    else -> fraction("disk")
}?.coerceIn(0.0,1.0)
fun Number?.one() = this?.let { String.format(Locale.US,"%.1f",toDouble()) } ?: "—"
fun Number?.whole() = this?.toDouble()?.roundToLong()?.toString() ?: "—"
fun Obj?.value(i: Int) = when (i) {
    3 -> num("temp").whole()
    4 -> num("net_down")?.div(1e6).one()
    else -> level(i)?.times(100).whole()
}
// Recheck the exact payload after the system prompt. Updates can arrive behind it.
fun Obj.approvable(now: Long): Boolean {
    val text = str("command") ?: return false
    val expires = long("expires_at") ?: return false
    return !str("id").isNullOrBlank() && text.isNotBlank() && expires>now &&
        ("truncated" !in this || flag("truncated")==false)
}

/**
 * What a closed connection says about the pairing. Only 4403 means that somebody removed this phone. 4401 can pass: a service from before 4408
 * also says it when a hello came too late, which a phone that just woke up on a slow network does time after time.
 */
enum class Answer { Lost, Refused, Removed }
fun answer(status: Int, refusals: Int) = when {
    status==4403 -> Answer.Removed
    status==4401 && refusals>1 -> Answer.Refused
    else -> Answer.Lost
}
/** Seldom, because a pairing that is really gone would be asked about for ever. Opening the app asks at once. */
const val REFUSED = 300000L
fun retry(attempt: Int) = min(30000L,1000L shl attempt.coerceIn(0,5))
fun quiet(hour: Int, start: Int, end: Int) =
    if (start <= end) hour in start until end else hour >= start || hour < end

class Episodes(val active: MutableSet<String> = mutableSetOf()) {
    fun edge(key: String, enter: Boolean, clear: Boolean): Boolean {
        if (clear) active.remove(key)
        return enter && active.add(key)
    }
    fun check(s: Obj?, offlineMs: Long): List<String> {
        val b = s.obj("battery").num("level")
        val t = s.num("temp")
        val m = s.fraction("mem")
        val d = s.fraction("disk")
        return buildList {
            if (b != null && edge("Battery low",b<=20,b>=25)) add("Battery low")
            if (t != null && edge("Laptop hot",t>=90,t<=85)) add("Laptop hot")
            if (m != null && edge("Memory low",m>0.95,m<=0.92)) add("Memory low")
            if (d != null && edge("Disk nearly full",d>0.95,d<=0.92)) add("Disk nearly full")
            if (edge("Laptop unreachable",offlineMs>=600000,offlineMs==0L)) add("Laptop unreachable")
        }
    }
}
/** A tile on the home grid, in cells. The grid is [COLUMNS] wide and as long as it needs to be. */
data class Tile(val id: Int,val x: Int,val y: Int,val w: Int,val h: Int,val style: Int=0) {
    fun meets(o: Tile) = x<o.x+o.w && o.x<x+w && y<o.y+o.h && o.y<y+h
    override fun toString() = "$id:$x,$y,$w,$h,$style"
}
val tileStyles = listOf("Number and graph","Graph","Dial","Fill","Number")
const val COLUMNS = 4
const val TALLEST = 4
val firstTiles = listOf(Tile(1,0,0,2,2),Tile(2,2,0,2,2),Tile(6,0,2,4,2),Tile(7,0,4,4,2),Tile(8,0,6,2,2),Tile(3,2,6,2,2))
/** Every widget there is, with what the gallery says about it. The first size is the one it arrives with. */
val widgets = listOf(
    0 to "Charge and time left",1 to "How hard it is working",2 to "Memory in use",3 to "How warm it runs",
    4 to "Download speed",5 to "Space in use",6 to "Music on either device",7 to "Claude and Codex, side by side",
    8 to "Send and receive",9 to "Send what you copied",10 to "Lock it from here")
private val readings = listOf(2 to 2,4 to 2,4 to 3,4 to 4,2 to 3,2 to 1,4 to 1,1 to 1)
fun sizes(id: Int): List<Pair<Int,Int>> = when (id) {
    in 0..5 -> readings
    6 -> listOf(4 to 2,4 to 3,2 to 2,4 to 1)
    7 -> listOf(4 to 2,4 to 3)
    else -> listOf(2 to 2,2 to 1,4 to 1,1 to 1)
}
/** The closest size the widget can really show. */
fun size(id: Int,w: Int,h: Int) = sizes(id).minBy { (a,b) -> abs(a-w)*2+abs(b-h)*2+(if (a==w || b==h) 0 else 1) }
/** What Home looks like: one big display, and at most one of each widget. The display's reading is never a tile too. */
data class Layout(val display: Int,val tiles: List<Tile>) {
    fun add(id: Int): Layout {
        if (id==display || tiles.any { it.id==id }) return this
        val (w,h) = sizes(id).first()
        return copy(tiles=tidy(tiles+spot(Tile(id,0,tiles.maxOfOrNull { it.y+it.h } ?: 0,w,h),tiles)))
    }
    fun remove(id: Int) = copy(tiles=tidy(tiles.filter { it.id!=id }))
    /** The tile and the display trade places, so nothing is shown twice and nothing disappears. */
    fun show(id: Int) = if (id !in 0..5 || id==display) this else
        copy(display=id,tiles=tiles.filter { it.id!=display }.map { if (it.id==id) it.copy(id=display) else it })
    /** One step earlier or later in reading order, for whoever cannot drag. */
    fun step(id: Int,by: Int): Layout {
        val order = tiles.sortedWith(compareBy(Tile::y,Tile::x)).toMutableList()
        val i = order.indexOfFirst { it.id==id }
        val j = i+by
        if (i<0 || j !in order.indices) return this
        order.add(j,order.removeAt(i))
        val placed = mutableListOf<Tile>()
        for (t in order) {
            val floor = placed.lastOrNull()?.y ?: 0
            placed.add(generateSequence(floor) { it+1 }.firstNotNullOf { y ->
                (0..COLUMNS-t.w).map { t.copy(x=it,y=y) }.firstOrNull { c -> placed.none(c::meets) } })
        }
        return copy(tiles=placed)
    }
    override fun toString() = "$display|"+tiles.joinToString(";")
}
val firstLayout = Layout(0,firstTiles)
/** Reads what was saved and mends it: no doubles, no overlaps, only sizes a widget can show. */
fun readLayout(saved: String?): Layout? {
    val parts = saved?.split('|') ?: return null
    val display = parts.first().toIntOrNull()?.takeIf { it in 0..5 } ?: return null
    return mend(display,readTiles(parts.getOrNull(1) ?: "",names.indices) ?: return null)
}
fun mend(display: Int,tiles: List<Tile>): Layout {
    val placed = mutableListOf<Tile>()
    for (t in tiles.filter { it.id!=display }.distinctBy { it.id }.sortedWith(compareBy(Tile::y,Tile::x))) {
        val (w,h) = size(t.id,t.w,t.h)
        placed.add(spot(t.copy(x=t.x.coerceIn(0,COLUMNS-w),w=w,h=h),placed))
    }
    return Layout(display,tidy(placed))
}
/** Homes from before the widget gallery. Files was a button below the tiles then, so it comes along as a tile. */
fun oldLayout(grid: String?,list: String?,mode: Int): Layout? {
    val tiles = readTiles(grid,names.indices) ?: list?.let(::oldTiles) ?: return null
    return mend(mode.coerceIn(0,5),tiles).add(8)
}
/** The closest free place, so that what makes room moves as little as possible. */
fun spot(t: Tile,taken: List<Tile>): Tile {
    val end = (taken.maxOfOrNull { it.y+it.h } ?: 0)
    var best: Tile? = null
    var least = Int.MAX_VALUE
    for (y in 0..end) for (x in 0..COLUMNS-t.w) {
        val c = t.copy(x=x,y=y)
        val far = (y-t.y)*(y-t.y)*2+(x-t.x)*(x-t.x)
        if (far<least && taken.none(c::meets)) {
            best = c
            least = far
        }
    }
    return best ?: t.copy(x=0,y=end)
}
/**
 * Where everything goes when [moved] is put down. Always worked out from the tiles as they were when it was
 * picked up: starting from the last preview instead makes two tiles swap back and forth under the finger.
 */
fun arrange(tiles: List<Tile>,moved: Tile): List<Tile> {
    val fixed = moved.copy(x=moved.x.coerceIn(0,COLUMNS-moved.w),y=moved.y.coerceAtLeast(0))
    val others = tiles.filter { it.id!=moved.id }
    val (hit,free) = others.partition(fixed::meets)
    val placed = (free+fixed).toMutableList()
    hit.sortedWith(compareBy(Tile::y,Tile::x)).forEach { placed.add(spot(it,placed)) }
    return tiles.map { t -> placed.first { it.id==t.id } }
}
/** Closes rows that nothing touches any more. */
fun tidy(tiles: List<Tile>): List<Tile> {
    val used = tiles.flatMap { it.y until it.y+it.h }.toSet()
    return tiles.map { t -> t.copy(y=(0 until t.y).count { it in used }) }
}
fun readTiles(saved: String?,known: IntRange): List<Tile>? {
    val out = mutableListOf<Tile>()
    for (part in (saved ?: return null).split(';').filter { it.isNotBlank() }) {
        val n = part.split(':',',').map { it.toIntOrNull() ?: return null }
        if (n.size !in 5..6) return null
        val t = Tile(n[0],n[1],n[2],n[3],n[4],(n.getOrNull(5) ?: 0).coerceIn(tileStyles.indices))
        if (t.id !in known || t.w !in 1..COLUMNS || t.h !in 1..TALLEST || t.x !in 0..COLUMNS-t.w || t.y !in 0..200 || out.any { it.id==t.id || it.meets(t) }) continue
        out.add(t)
    }
    return tidy(out)
}
/** The list of tiles that versions before the grid saved: 6 and up meant full width. */
fun oldTiles(saved: String): List<Tile> {
    val out = mutableListOf(Tile(6,0,0,4,2))
    var cursor = 0
    saved.split(',').mapNotNull { it.toIntOrNull()?.takeIf { n -> n in 0..11 } }.distinctBy { it%6 }.forEach {
        val span = if (it>=6) 2 else 1
        if (span==2 && cursor%2==1) cursor++
        out.add(Tile(it%6,cursor%2*2,cursor/2*2+2,span*2,2))
        cursor += span
    }
    return tidy(out)
}

private fun hash(n: Double): Double {
    val s = sin(n*127.1)*43758.5
    return s-floor(s)
}
fun field(mode: Int,x: Double,y: Double,t: Double,rows: Int,f: Double,charging: Boolean,cores: DoubleArray): Double {
    return when (mode) {
        0 -> {
            val s = 1-f*0.98+sin(x*7+t*1.6)*0.022+sin(x*13-t*2.3)*0.012
            if (y<s) return 0.14
            if (charging) {
                val c = hash(floor(x*18))
                val b = (c*9+t*(0.12+c*0.2))%1
                if (abs(1-y-b)<0.03) return 1.05
            }
            0.62+0.2*sin(y*20-t*2+x*5)
        }
        1 -> {
            if (cores.isEmpty()) return 0.1
            val p = x*cores.size
            val i = min(cores.lastIndex,floor(p).toInt())
            when {
                p-i<0.12 -> 0.0
                cores[i].isNaN() -> 0.1
                1-y<cores[i] -> 0.85
                else -> 0.13
            }
        }
        2 -> if ((floor((1-y)*12)+x)/12<f) 0.6+0.25*sin(x*14+y*9-t*1.5) else 0.13
        3 -> {
            val d = hypot((x-0.5)*1.1,y-1.05)
            (f*1.75-d+sin(d*22-t*3)*0.13).coerceIn(0.1,1.0)
        }
        4 -> {
            val h = hash(floor(y*rows/2)+3)
            val q = x*0.8-t*(0.12+f*0.5)*(0.5+h)+h*7
            if (q-floor(q)<0.2+f*0.3) 0.85*(q-floor(q))/(0.2+f*0.3)+0.15 else 0.1
        }
        else -> {
            val a = (atan2(x-0.5,0.5-y)/6.283+1)%1
            val d = hypot(x-0.5,y-0.5)
            if (d>0.33 && d<0.52) (if (a<f) 0.8 else 0.22) else 0.08
        }
    }
}
/** A tile with one of its sides pulled by some cells. [sx] and [sy] say which side: -1 left or top, 1 right or bottom. */
fun stretch(t: Tile,sx: Int,sy: Int,dx: Int,dy: Int): Tile {
    // Only sizes the widget can show. The side that is not pulled stays put, unless the widget would leave the screen.
    val low = t.y+t.h
    val want = if (sx!=0) t.w+sx*dx else t.h+sy*dy
    val (w,h) = sizes(t.id).filter { sy>=0 || it.second<=low }
        .minByOrNull { (w,h) -> if (sx!=0) abs(w-want)*8+abs(h-t.h) else abs(h-want)*8+abs(w-t.w) } ?: return t
    val x = if (sx<0) max(0,t.x+t.w-w) else min(t.x,COLUMNS-w)
    return t.copy(x=x,y=if (sy<0) low-h else t.y,w=w,h=h)
}
/** "Claude, 5 hours" */
fun Obj.title() = (if (str("tool")=="codex") "Codex, " else "Claude, ")+(str("name") ?: "limit").lowercase()
/** How much of a plan is used, or how many tokens when the tool does not say what the plan allows. */
fun Obj.used() = num("used")?.let { it.whole()+"%" } ?: long("tokens")?.let(::thousands) ?: "—"
/** Short enough for the chip in the status bar. */
fun brief(ms: Long?): String {
    val m = (ms ?: return "").coerceAtLeast(0)/60000
    return if (m<60) "${m}m" else if (m<1440) "${m/60}h" else "${m/1440}d"
}
/** The one agent worth a place in the Now Bar: the pinned one, then whoever is waiting, then the latest at work. */
fun featured(agents: List<Obj>,pin: String?): Obj? {
    agents.firstOrNull { it.str("id")==pin && it.str("state") in listOf("needs","work") }?.let { return it }
    agents.firstOrNull { it.str("state")=="needs" }?.let { return it }
    return agents.filter { it.str("state")=="work" }.maxByOrNull { it.long("started_at") ?: 0 }
}

/** One window of one plan, ready to draw. */
data class Share(val name: String,val used: Double?,val line: String,val note: String)
/** Two plans, always in the same order and always both there, whatever has been reported. */
fun Feed.shares(tool: String,now: Long): List<Pair<String?,List<Share>>> {
    val mine = limits.filter { (it.str("tool") ?: "claude")==tool }
    // Tokens come over other spans than the plan's windows, so they keep their own names.
    val counted = mine.filter { it.num("used")==null && it.long("tokens")!=null }
    if (counted.isNotEmpty() && mine.none { it.num("used")!=null }) return listOf(null to counted.take(2).map {
        Share(it.str("name") ?: "Used",null,thousands(it.long("tokens")!!)+" tokens","Share of the plan unknown") })
    return mine.groupBy { it.str("account") }.ifEmpty { mapOf(null to emptyList()) }.map { (account,all) ->
        account to listOf("5 hours","Week").map { name ->
            val l = all.firstOrNull { it.str("name")==name }
            val used = l.num("used")
            val reset = l.long("resets_at")
            val at = l.long("at")
            when {
                l==null -> Share(name,null,"—","No report yet")
                used==null || reset!=null && reset<=now -> Share(name,null,"New","Waiting for the first report")
                else -> Share(name,used,used.whole()+"%",when {
                    reset!=null -> "Resets in "+shortly(reset-now)
                    used==0.0 -> "Not started"
                    at!=null -> "As of "+ago(now-at)
                    else -> "Reset time unknown"
                })
            }
        }
    }
}
fun shortly(ms: Long): String {
    val m = ms.coerceAtLeast(0)/60000
    return when {
        m<1 -> "less than a minute"
        m<60 -> "$m min"
        m<1440 -> "${m/60} h"+(if (m%60>0) " ${m%60} min" else "")
        else -> "${m/1440} d"+(if (m%1440>=60) " ${m%1440/60} h" else "")
    }
}
/** The oldest report on a card, once it is old enough to matter. */
fun Feed.reported(tool: String,now: Long) = limits.filter { it.str("tool")==tool && it.num("used")!=null }
    .mapNotNull { it.long("at") }.maxOrNull()?.let { now-it }?.takeIf { it>1800000 }

/** The top of a chart. Network and power have no natural end, so their own highest value is it. */
fun ceiling(k: Int,values: List<Double?>) = when (k) {
    2 -> maxOf(100.0,values.filterNotNull().maxOrNull() ?: 0.0)
    4,5 -> maxOf(1.0,values.filterNotNull().maxOrNull() ?: 0.0)
    else -> 100.0
}
/** One figure on the Day page. Small amounts of network traffic are not rounded away. */
fun figure(k: Int,v: Double) = if (k==4 && v<10) v.one() else v.whole()
/** What the Day page shows, worked out from one history message. */
class DayView(day: Obj?) {
    val start = day.long("start")
    val step = day.long("step_ms")
    val hours = day.long("hours")?.toInt() ?: step?.let { (it/75000).toInt() }
    val series = listOf("cpu","mem","temp","battery","net","power").map { key -> day.samples(key).let { if (key=="net") it.map { v -> v?.div(1e6) } else it } }
    /** An early service keeps no network or power. That is not the same as having no sensor. */
    val kept = if (day?.get("net") is JsonArray && day["power"] is JsonArray) 6 else 4
    val runs = day.list("runs").orEmpty().filter { it.long("start")!=null }
    fun at(i: Int) = if (start==null || step==null) null else start+i*step
    val last = (47 downTo 0).firstOrNull { i -> series.any { it.getOrNull(i)!=null } }
    fun covered(k: Int) = series[k].count { it!=null }
    fun low(k: Int) = series[k].withIndex().filter { it.value!=null }.minByOrNull { it.value!! }?.index
    fun high(k: Int) = series[k].withIndex().filter { it.value!=null }.maxByOrNull { it.value!! }?.index
    /** How long each run lasted within some columns. Every run that touches them counts, not only the first. */
    fun during(from: Int,to: Int,now: Long): List<Pair<Obj,Long>> {
        val a = at(from) ?: return emptyList()
        val b = min(at(to+1)!!,now)
        return runs.mapNotNull { r ->
            val length = min(r.long("end") ?: now,b)-max(r.long("start")!!,a)
            if (length>0) r to length else null
        }
    }
    /** Time with at least one session of [tool] at work, so two at once do not count double. */
    fun worked(tool: String,now: Long): Long {
        var total = 0L
        var until = at(0) ?: return 0
        for ((r,_) in during(0,47,now).filter { it.first.str("tool")==tool }.sortedBy { it.first.long("start") }) {
            val a = max(r.long("start")!!,until)
            val b = min(r.long("end") ?: now,now)
            if (b>a) { total += b-a; until = b }
        }
        return total
    }
}
/** The day without what the agents were asked. The tool's name stands in for it. */
private fun JsonObject.untitled() = JsonObject(this + ("runs" to JsonArray(list("runs").orEmpty().map { JsonObject(it - "title") })))

/** A candidate comes before its release, so 0.2.0-rc.1 is older than 0.2.0. */
private fun rank(v: String?) = Regex("\\d+").findAll(v ?: "0").map { it.value.toLong() }.toList().let { n ->
    List(4) { i -> n.getOrNull(i) ?: if (i==3) 1_000_000L else 0L }
}
/** What to do when the laptop has another version, or null when they are the same. An early laptop says none. */
fun mismatch(phone: String,laptop: String?): String? {
    if (phone==laptop) return null
    val behind = rank(laptop).zip(rank(phone)).firstOrNull { (a,b) -> a!=b }?.let { (a,b) -> a<b } ?: return null
    return "Update the ${if (behind) "laptop" else "phone"}. It has the older version, and some things may not work."
}
