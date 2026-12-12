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
    val history: List<List<Double?>> = List(6) { emptyList() }
) {
    fun update(msg: Obj, now: Long): Feed = when (msg.str("type")) {
        "welcome" -> if (msg.long("protocol") == 1L) copy(laptop = msg.obj("laptop"), online = true,
            seen = now, demo = msg.flag("demo") == true) else this
        "stats" -> {
            val s = msg.obj("stats")
            copy(stats = s, seen = now, history = List(6) { (history[it] + s.level(it)).takeLast(48) })
        }
        "agents" -> copy(agents = msg.list("agents")?.filter { it.str("id") != null }?.distinctBy { it.str("id") })
        "procs" -> copy(procs = msg.list("procs"))
        "history" -> copy(day = msg)
        "decided" -> copy(agents = agents?.map {
            if (msg.str("approval_id") != null && it.obj("approval").str("id") == msg.str("approval_id"))
                JsonObject(it - "approval") else it
        })
        else -> this
    }
}
val names = listOf("Battery","CPU","Memory","Temp","Network","Disk")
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
data class Cell(val id: Int, val row: Int, val column: Int, val span: Int)
fun layout(tiles: List<Int>): List<Cell> {
    var cursor = 0
    return tiles.map {
        val span = if (it >= 6) 2 else 1
        if (span == 2 && cursor%2 == 1) cursor++
        Cell(it%6,cursor/2,cursor%2,span).also { cursor += span }
    }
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
