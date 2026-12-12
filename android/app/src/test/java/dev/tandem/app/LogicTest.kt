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
    @Test fun tilePacking() {
        assertEquals(listOf(Cell(0,0,0,1),Cell(2,1,0,2),Cell(4,2,0,1),Cell(1,2,1,1)),
            layout(listOf(0,8,4,1)))
        assertTrue(layout(emptyList()).isEmpty())
        repeat(64) { mask ->
            val cells = layout(List(6) { it+if (mask and (1 shl it)!=0) 6 else 0 })
            val spots = cells.flatMap { c -> List(c.span) { c.row to c.column+it } }
            assertEquals(spots.size,spots.distinct().size)
            assertTrue(spots.all { it.second in 0..1 })
        }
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
