package dev.tandem.app

import org.junit.Assert.*
import org.junit.Test
import kotlinx.serialization.json.*
import kotlin.math.abs

class LogicTest {
    @Test fun hostBoundaries() {
        listOf("localhost","127.0.0.1","::1","100.64.0.0","100.127.255.255",
            "fd7a:115c:a1e0::123","box.ts.net","box.user.ts.net").forEach { assertTrue(it,allowed(it)) }
        listOf("","100.63.255.255","100.128.0.0","100.64.0.256","100.064.0.1","127.1","0.0.0.0",
            "192.168.0.1","fd7a:115c:a1e1::1","::ffff:8.8.8.8","::","ts.net",".ts.net","x.ts.net.evil",
            "a.ts.net:80","a.ts.net@evil","a.ts.net/","x.ts.net?url=127.0.0.1","x%2ets.net").forEach { assertFalse(it,allowed(it)) }
    }
    @Test fun pairing() {
        val qr = "tandem://pair?host=pc.ts.net&port=8737&code=ABCD-EFGH-JKMN&name=My+PC"
        assertEquals("pc.ts.net" to "ABCDEFGHJKMN",scan(qr))
        assertNull(scan(qr.replace("pc.ts.net","192.0.2.1")))
        assertNull(scan(qr.replace("8737","8080")))
        assertNull(scan("garbage"))
        assertNull(code("0000-0000-0000"))
    }
    @Test fun nullableProtocol() {
        assertNull(parse("{"))
        assertNull(parse("[]"))
        assertNull(parse(" ".repeat(262145)))
        val blank = Feed()
        assertSame(blank,blank.update(frame("future"),5))
        val live = blank.update(frame("welcome") { put("protocol",1) },10)
        assertTrue(live.online)
        assertFalse(blank.update(frame("welcome") { put("protocol",2) },10).online)
        val s = parse("""{"type":"stats","stats":{"cpu":0,"temp":null,"disk_used":0,"disk_total":0,"battery":null,"net_down":3500000}}""")!!
        val f = live.update(s,11)
        assertEquals("0",f.stats.value(1))
        assertEquals("—",f.stats.value(3))
        assertEquals("—",f.stats.value(5))
        assertEquals("3.5",f.stats.value(4))
        assertNull(f.stats.level(0))
        assertEquals(11L,f.seen)
        assertEquals(listOf<Double?>(null,0.0,61.5),parse("""{"cpu":[null,0,61.5]}""").samples("cpu"))
    }
    @Test fun decisionRetiresOnlyItsOwnRequest() {
        val f = Feed().update(parse("""{"type":"agents","agents":[{"id":"a","approval":{"id":"x"}},{"id":"b","approval":{"id":"y"}}]}""")!!,1)
            .update(frame("decided") { put("approval_id","x") },2)
        assertNull(f.agents!![0].obj("approval"))
        assertEquals("y",f.agents[1].obj("approval").str("id"))
    }
    @Test fun conversationGrowsAndStaysBounded() {
        fun part(id: String,n: Int,reset: Boolean) = frame("thread") {
            put("id",id); put("reset",reset); put("more",false)
            put("items",buildJsonArray { repeat(n) { add(buildJsonObject { put("who","agent"); put("text","$it") }) } })
        }
        val open = Feed(talk=Talk("a"))
        assertNull("still opening",open.talk!!.items)
        assertSame("another agent's",open,open.update(part("b",3,true),1))
        val f = open.update(part("a",3,true),1).update(part("a",2,false),1)
        assertEquals(5,f.talk!!.items!!.size)
        assertFalse(f.talk.more)
        assertEquals(1,f.update(part("a",1,true),1).talk!!.items!!.size)
        val full = f.update(part("a",500,false),1).talk!!
        assertEquals(400,full.items!!.size)
        assertTrue(full.more)
        assertNull(Feed().update(part("a",1,true),1).talk)
    }
    @Test fun messagesKeepTheirMarks() {
        assertEquals(listOf(' ' to "Moved ",'*' to "it",' ' to " to ",'`' to "a*b*c"),pieces("Moved **it** to `a*b*c`"))
        assertEquals(listOf(' ' to "Got:",'#' to "x = **1**",' ' to "Fixed."),pieces("Got:\n```js\nx = **1**\n```\nFixed."))
        assertEquals(listOf(' ' to "a ` b ** c"),pieces("a ` b ** c"))
    }
    @Test fun usage() {
        val a = parse("""{"mem":1940000000,"cpu":21.4,"context":50000,"window":200000}""")!!
        assertEquals(listOf("1.9 GB","21% CPU","25% context"),a.uses())
        assertEquals(listOf("560 MB","126k context"),parse("""{"mem":560000000,"cpu":null,"context":126000,"window":null}""")!!.uses())
        assertEquals(emptyList<String>(),parse("{}")!!.uses())
    }
    @Test fun stickyKeys() {
        val k = StickyKeys()
        k.tapCtrl(1000)
        assertEquals(4,k.mask)
        k.clearTransients()
        assertEquals("one key only",0,k.mask)
        k.tapCtrl(5000)
        k.tapCtrl(5200)
        k.tapAlt(9000)
        k.clearTransients()
        assertEquals("a double tap locks",4,k.mask)
        k.tapCtrl(12000)
        assertEquals(0,k.mask)
        k.tapAlt(20000)
        k.tapAlt(21000)
        assertEquals("a slow second tap lets go",0,k.mask)
    }
    @Test fun demoShellRunsNothing() {
        val out = StringBuilder()
        val shell = FakeShell { out.append(it) }
        shell.type("rn\u007fm -rf /\r".toByteArray())
        assertTrue(out.contains("nothing ran"))
        assertTrue(out.startsWith("\u001b[2mThis is a demo"))
    }
    @Test fun terminalChallenge() {
        assertEquals("tandem-terminal-open-v1\nphone\nabc",challenge("phone","abc").decodeToString())
    }
    @Test fun reconnect() {
        assertEquals(listOf(1000L,2000L,4000L,8000L,16000L,30000L,30000L),(0..6).map(::retry))
        assertEquals(30000L,retry(Int.MAX_VALUE))
    }
    @Test fun quietAcrossMidnight() {
        assertTrue(quiet(22,22,7))
        assertTrue(quiet(1,22,7))
        assertFalse(quiet(7,22,7))
        assertTrue(quiet(13,12,15))
    }
    @Test fun episodesRearmAfterRecovery() {
        val e = Episodes()
        fun battery(b: Int) = e.check(parse("""{"battery":{"level":$b}}"""),0)
        assertEquals(1,battery(20).size)
        assertTrue(battery(21).isEmpty())
        assertTrue(e.check(null,0).isEmpty())
        assertTrue(battery(19).isEmpty())
        assertTrue(battery(25).isEmpty())
        assertEquals(1,battery(19).size)
        assertTrue(e.check(null,599999).isEmpty())
        assertEquals(1,e.check(null,600000).size)
        assertTrue(e.check(null,610000).isEmpty())
        assertTrue(e.check(null,0).isEmpty())
        assertEquals(1,e.check(null,601000).size)
        val s = parse("""{"temp":90,"mem_used":96,"mem_total":100,"disk_used":96,"disk_total":100}""")
        assertEquals(3,e.check(s,0).size)
        assertTrue(e.check(s,0).isEmpty())
        assertTrue(e.check(parse("""{"temp":84,"mem_used":90,"mem_total":100,"disk_used":90,"disk_total":100}"""),0).isEmpty())
        assertEquals(3,e.check(s,0).size)
    }
    private fun sound(tiles: List<Tile>) {
        for (t in tiles) {
            assertTrue(t.x>=0 && t.y>=0 && t.x+t.w<=COLUMNS)
            for (o in tiles) assertTrue("$t meets $o",o.id==t.id || !t.meets(o))
        }
    }
    @Test fun tilesMakeRoom() {
        sound(firstTiles)
        for (t in firstTiles) for (x in -1..4) for (y in -1..9) {
            val next = arrange(firstTiles,t.copy(x=x,y=y))
            sound(next)
            assertEquals(firstTiles.map { it.id },next.map { it.id })
            // The same finger position always gives the same picture, whatever came before it.
            assertEquals(next,arrange(firstTiles,t.copy(x=x,y=y)))
            sound(tidy(next))
        }
        // A free place takes the tile and leaves the others alone.
        val moved = arrange(listOf(Tile(0,0,0,2,2),Tile(1,0,2,2,2)),Tile(0,2,0,2,2))
        assertEquals(Tile(1,0,2,2,2),moved[1])
    }
    @Test fun tilesResize() {
        val t = Tile(0,1,1,2,2)
        assertEquals(Tile(0,1,1,3,2),stretch(t,1,0,5,0))
        assertEquals(Tile(0,0,1,3,2),stretch(t,-1,0,-4,0))
        assertEquals(Tile(0,1,2,2,1),stretch(t,0,-1,0,3))
        assertEquals(Tile(0,1,1,2,TALLEST),stretch(t,0,1,0,9))
    }
    @Test fun tilesAreKept() {
        val styled = firstTiles.map { it.copy(style=1) }
        assertEquals(styled,readTiles(styled.joinToString(";"),0..7))
        assertEquals(1,readTiles("0:0,0,2,2;99:0,0,1,1;1:0,0,2,2;2:3,0,2,2",0..7)!!.size)
        assertNull(readTiles("nonsense",0..7))
        sound(oldTiles("0,1,8,3,4"))
        assertEquals(4,oldTiles("0,1,8,3,4").first { it.id==2 }.w)
    }
    @Test fun phoneLink() {
        assertEquals("on",ability(true,true,true))
        assertEquals("needs_permission",ability(true,true,false))
        assertEquals("off",ability(false,true,false))
        assertEquals("unsupported",ability(true,false,true))
        assertTrue(mirrored(false,false,false,false,true,true))
        assertFalse(mirrored(true,false,false,false,false,true))
        assertFalse(mirrored(false,false,false,true,true,true))
        assertTrue(mirrored(false,false,false,true,false,true))
        assertEquals("bytes 0-1048575/5000000",chunk(0,5000000))
        assertEquals("bytes 4194304-4999999/5000000",chunk(4194304,5000000))
        assertEquals("passwd",fileName("../../etc/passwd"))
        assertEquals("file",fileName("..."))
        assertEquals("a…",clip("a\uD83D\uDE00b",2))
        assertNull(number("My Bank"))
        assertEquals("+27 82 000 0000",number(" +27 82 000 0000 "))
        assertEquals("laptop",audible(false,true))
        assertEquals("phone",audible(true,true))
        assertNull(audible(null,null))
        assertEquals("sending",smsState(4))
        assertEquals("missed",callKind(3))
        val m = Meter()
        assertNull(m.at(0,0))
        assertEquals(1000L,m.at(1000,1000))
        assertNull(m.at(0,1100))
        assertEquals("To laptop, 50% of 40 MB, 2.0 MB/s, 10 s left",Transfer("a","a",40000000,20000000,false,speed=2000000).note())
        assertEquals("3h",brief(3*3600000L+5))
    }
    @Test fun dotFields() {
        fun sample(i: Int,x: Double,y: Double) = field(i,x,y,0.0,60,0.5,false,DoubleArray(16) { 0.5 })
        assertEquals(0.14,sample(0,0.5,0.01),1e-9)
        assertEquals(0.0,sample(1,0.0,0.7),1e-9)
        assertEquals(0.85,sample(1,0.03,0.7),1e-9)
        assertEquals(0.13,sample(2,0.5,0.01),1e-9)
        assertEquals(0.08,sample(5,0.5,0.5),1e-9)
        for (i in 0..5) for (j in 0 until 54) for (k in 0 until 60) {
            assertTrue(sample(i,(j+0.5)/54,(k+0.5)/60) in 0.0..1.25)
        }
    }

    @Test fun approvalRequiresTheWholeLiveCommand() {
        val a = buildJsonObject {
            put("id","x")
            put("expires_at",2000L)
            put("command","alpha")
        }
        assertTrue(a.approvable(1999))
        assertFalse(a.approvable(2000))
        assertFalse(JsonObject(a-"command").approvable(1))
        assertFalse(JsonObject(a+("truncated" to JsonPrimitive(true))).approvable(1))
        assertFalse(JsonObject(a+("truncated" to JsonPrimitive("false"))).approvable(1))
    }
}
