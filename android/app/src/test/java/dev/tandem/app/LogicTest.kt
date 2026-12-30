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
    @Test fun titlesLeaveWithSharing() {
        val day = Json.parseToJsonElement("""{"type":"history","runs":[{"tool":"codex","title":"Private","start":1,"end":null}]}""").jsonObject
        val open = Feed().update(day,1)
        assertEquals("Private",open.day.list("runs")!![0].str("title"))
        val shut = open.update(Json.parseToJsonElement("""{"type":"sharing","agents":"off"}""").jsonObject,2)
        assertNull(shut.day.list("runs")!![0].str("title"))
        assertEquals("codex",shut.day.list("runs")!![0].str("tool"))
        assertNull("One that was on its way",shut.update(day,3).day.list("runs")!![0].str("title"))
        assertNull(open.copy(talk=Talk("a")).update(Json.parseToJsonElement("""{"type":"sharing","agents":"off"}""").jsonObject,2).talk)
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
    @Test fun sessionsGoWithTheirPermission() {
        val on = Feed().update(parse("""{"type":"terminal","state":"on"}""")!!,1).update(parse("""{"type":"sessions","folders":["~"],"sessions":[{"id":"tandem-1"}]}""")!!,2)
        assertEquals("tandem-1",on.sessions.list("sessions")!![0].str("id"))
        assertNull(on.update(parse("""{"type":"terminal","state":"off"}""")!!,3).sessions)
    }
    @Test fun spokenWordsJoin() {
        assertEquals("fix the login",joined("fix the "," login "))
        assertEquals("fix",joined("","fix"))
        assertEquals("fix ",joined("fix "," "))
    }
    @Test fun terminalChallenge() {
        assertEquals("tandem-terminal-open-v1\nphone\nabc",challenge("phone","abc").decodeToString())
    }
    @Test fun reconnect() {
        assertEquals(listOf(1000L,2000L,4000L,8000L,16000L,30000L,30000L),(0..6).map(::retry))
        assertEquals(30000L,retry(Int.MAX_VALUE))
    }
    @Test fun lateIsNotRemoved() {
        assertEquals(Answer.Lost,answer(0,0))
        assertEquals(Answer.Lost,answer(4408,0))
        assertEquals(Answer.Lost,answer(4401,1))
        // However often, only the laptop's own word ends it.
        for (n in 2..50) assertEquals(Answer.Refused,answer(4401,n))
        assertEquals(Answer.Lost,answer(0,2))
        assertEquals(Answer.Removed,answer(4403,0))
    }
    @Test fun saysWhyThereIsNoLink() {
        val lost = Feed(lost=1000,seen=500)
        assertEquals("Icarus is offline",lost.status(9_000_000,"Icarus"))
        // Something answered, so it is not offline, and there is nothing to be patient about.
        assertEquals("Icarus doesn’t accept this phone",lost.copy(refused=true).status(1001,"Icarus"))
        assertEquals("Icarus removed this phone",lost.copy(removed=true).waiting(1001,"sessions","Icarus"))
        val back = lost.copy(refused=true).update(parse("""{"type":"welcome","protocol":1,"laptop":{}}""")!!,2000)
        assertFalse(back.refused)
        assertEquals("Icarus, live",back.status(2000,"Icarus"))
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
        val t = Tile(0,0,1,2,2)
        // Half way to the next size is enough, and a small pull changes nothing.
        assertEquals(t,grow(t,1,0.4f,0.3f))
        assertEquals(Tile(0,0,1,4,2),grow(t,1,1.2f,0f))
        assertEquals(Tile(0,0,1,2,3),grow(t,1,0f,0.8f))
        assertEquals(Tile(0,0,1,4,4),grow(t,1,2f,2f))
        // At the right edge there is only room to the left, so that corner is the one to pull.
        val right = Tile(0,2,1,2,2)
        assertEquals(-1 to 1,corner(right) to corner(t))
        assertEquals(1,corner(Tile(0,0,0,4,2)))
        assertEquals(Tile(0,0,1,4,2),grow(right,-1,-1.2f,0f))
        assertEquals(Tile(0,3,1,1,1),grow(right,-1,1f,-1f))
        for (id in names.indices) for ((w,h) in sizes(id)) for (x in 0..COLUMNS-w) for (dx in -5..5) for (dy in -5..5) {
            val from = Tile(id,x,1,w,h)
            val n = grow(from,corner(from),dx.toFloat(),dy.toFloat())
            assertTrue("$n",(n.w to n.h) in sizes(id) && n.x>=0 && n.y==1 && n.x+n.w<=COLUMNS)
        }
    }
    /** The display's reading is never a tile as well, and no widget is there twice. */
    private fun whole(l: Layout) {
        sound(l.tiles)
        assertTrue("$l",l.tiles.none { it.id==l.display })
        assertEquals("$l",l.tiles.size,l.tiles.distinctBy { it.id }.size)
        assertTrue("$l",l.tiles.all { (it.w to it.h) in sizes(it.id) })
        assertEquals(l,readLayout(l.toString()))
    }
    @Test fun homeNeverShowsAnythingTwice() {
        whole(firstLayout)
        for (i in 0..5) whole(firstLayout.show(i))
        val swapped = firstLayout.show(1)
        assertEquals(1,swapped.display)
        assertEquals(firstLayout.tiles.first { it.id==1 }.copy(id=0),swapped.tiles.first { it.id==0 })
        assertEquals(firstLayout,swapped.show(0))
        assertEquals(firstLayout,firstLayout.show(7))
        var all = firstLayout
        for (i in names.indices) { all = all.add(i).add(i); whole(all) }
        assertEquals(names.indices.toSet(),all.tiles.map { it.id }.toSet()+all.display)
        for (i in names.indices) whole(all.remove(i))
        for (i in names.indices) for (by in listOf(-1,1)) whole(all.step(i,by))
        val order = { l: Layout -> l.tiles.sortedWith(compareBy(Tile::y,Tile::x)).map { it.id } }
        assertEquals(listOf(2,1),order(firstLayout.step(1,1)).take(2))
    }
    @Test fun oldHomesComeAlong() {
        assertNull(oldLayout(null,null,0))
        val old = oldLayout("0:0,0,2,2;1:2,0,2,2;6:0,2,4,2;2:0,4,3,3,1;1:0,7,2,2",null,1)!!
        whole(old)
        assertEquals(1,old.display)
        assertEquals(setOf(0,6,2,8),old.tiles.map { it.id }.toSet())
        assertEquals(1,old.tiles.first { it.id==2 }.style)
        whole(oldLayout(null,"0,1,8,3,4",0)!!)
        assertNull(readLayout("9|"))
        assertNull(readLayout("junk"))
        whole(readLayout("0|0:0,0,2,2;1:0,0,2,2;2:0,0,3,1")!!)
    }
    @Test fun pasteHidesNothing() {
        assertEquals("ls",pasted("ls\r\n"))
        assertEquals("ls\nrm x",pasted("ls\rrm x"))
        assertEquals("a[201~b\tc",pasted("a\u001b[201~b\tc\u0007"))
    }
    @Test fun linkStages() {
        val lost = Feed(lost=1000)
        assertEquals(Stage.Connecting,Feed().stage(9_000_000))
        assertEquals(Stage.Connecting,lost.stage(1000+PATIENCE-1))
        assertEquals(Stage.Offline,lost.stage(1000+PATIENCE))
        assertEquals(Stage.Live,lost.copy(online=true).stage(9_000_000))
        assertEquals("Connected. Waiting for usage.",Feed(online=true).waiting(0,"usage","Desk"))
    }
    /** What is kept between starts is numbers. Nothing that says what somebody was doing. */
    @Test fun savedReadingsHoldNoWords() {
        val feed = Demo().feed.copy(demo=false,seen=1_000_000,laptop=parse("""{"name":"Desk","threads":8,"ip":"1.2.3.4"}"""))
        val text = feed.snapshot().toString()
        for (secret in listOf("Fix login","npm","Spotify","spotify","Tidal","Chromium","1.2.3.4")) assertFalse(secret,secret in text)
        val back = restore(text,1_000_500)!!
        assertEquals(feed.stats,back.stats)
        assertEquals("Desk",back.laptop.str("name"))
        assertEquals(6,back.history.size)
        assertNull(back.agents)
        assertFalse(back.online)
        assertNull(restore(text,1_000_000+86400001L))
        assertNull(restore("nonsense",0))
        assertNull(Demo().feed.snapshot())
    }
    @Test fun plans() {
        fun limit(tool: String,name: String,used: Int?,reset: Long,account: String? = null) = buildJsonObject {
            put("tool",tool); put("name",name); put("used",used); put("resets_at",reset); put("at",0); account?.let { put("account",it) } }
        val feed = Feed(limits=listOf(limit("claude","5 hours",48,7_200_000,"Main"),limit("claude","Week",27,300_000_000,"Main"),
            limit("claude","5 hours",3,7_200_000,"Second"),limit("codex","5 hours",90,50)))
        val claude = feed.shares("claude",1000)
        assertEquals(listOf("Main","Second"),claude.map { it.first })
        assertEquals(listOf("48%","27%"),claude[0].second.map { it.line })
        assertEquals("Resets in 1 h 59 min",claude[0].second[0].note)
        assertEquals("No report yet",claude[1].second[1].note)
        // A window that has ended says nothing about the one that began.
        val codex = feed.shares("codex",1000).single().second
        assertNull(codex[0].used)
        assertEquals("Waiting for the first report",codex[0].note)
        assertEquals(2,Feed().shares("codex",0).single().second.size)
    }
    @Test fun dayFigures() {
        val day = parse("""{"start":0,"step_ms":1000,"hours":24,"cpu":[1,null,5],"mem":[2,3,4],"temp":[],"battery":[],
            "runs":[{"tool":"claude","title":"a","start":0,"end":3000},{"tool":"claude","title":"b","start":2000,"end":4000},{"tool":"codex","title":"c","start":2500,"end":null}]}""")
        val v = DayView(day)
        assertEquals(2,v.last)
        assertEquals(2,v.covered(0))
        assertEquals(0,v.low(0))
        assertEquals(2,v.high(0))
        assertNull(v.low(2))
        // Everything that ran in a column counts, and two at once are not two hours.
        assertEquals(listOf("a","b","c"),v.during(2,2,10000).map { it.first.str("title") })
        assertEquals(4000L,v.worked("claude",10000))
        assertEquals(7500L,v.worked("codex",10000))
        assertNull(DayView(null).last)
        // An early service keeps no network or power.
        assertEquals(4,v.kept)
        val more = DayView(parse("""{"start":0,"step_ms":1,"net":[2500000,null],"power":[]}"""))
        assertEquals(6,more.kept)
        assertEquals(listOf(2.5,null),more.series[4])
        assertEquals(listOf(100.0,104.0,1.0,40.0),listOf(ceiling(0,listOf(3.0)),ceiling(2,listOf(104.0)),ceiling(4,listOf(0.2,null)),ceiling(5,listOf(40.0))))
        assertEquals(listOf("0.2","24","8"),listOf(figure(4,0.24),figure(4,24.4),figure(5,7.6)))
        assertEquals("1 h 20 min",shortly(4_800_000))
    }
    @Test fun tilesAreKept() {
        val styled = firstTiles.map { it.copy(style=1) }
        assertEquals(styled,readTiles(styled.joinToString(";"),names.indices))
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
        assertEquals("é".repeat(116)+".pdf",fileName("é".repeat(200)+".pdf"))
        assertEquals("b".repeat(120),fileName("b".repeat(200)))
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

    /** SVG lets the two flags of an arc run into the next number. Android misreads that and draws a broken shape. */
    @Test fun marksKeepArcFlagsApart() {
        for (name in listOf("claude","codex")) {
            val xml = java.io.File("src/main/res/drawable/$name.xml").readText()
            for (path in Regex("pathData=\"([^\"]+)\"").findAll(xml))
                for (arc in Regex("[aA]([^a-zA-Z]+)").findAll(path.groupValues[1])) {
                    val n = arc.groupValues[1].trim().split(Regex("[ ,]+"))
                    assertEquals(name,0,n.size%7)
                    for (one in n.chunked(7)) assertTrue(name,one[3] in listOf("0","1") && one[4] in listOf("0","1"))
                }
        }
    }
    @Test fun theOlderSideIsNamed() {
        assertNull(mismatch("0.1.0","0.1.0"))
        assertTrue(mismatch("0.2.0","0.1.0")!!.startsWith("Update the laptop"))
        assertTrue(mismatch("0.9.9","0.10.0")!!.startsWith("Update the phone"))
        assertTrue(mismatch("0.2.0-rc.1","0.2.0")!!.startsWith("Update the phone"))
        assertTrue(mismatch("0.1.0",null)!!.startsWith("Update the laptop"))
    }
    @Test fun savedOrWhyNot() {
        val good = receipt("id","a.txt",0,ok=true,full=false)
        assertEquals("done",good.str("state")); assertNull(good.str("code")); assertEquals(0L,good.long("sent"))
        assertEquals("storage",receipt("id","a.txt",9,ok=false,full=true).str("code"))
        val lost = receipt("id","a.txt",9,ok=false,full=false)
        assertEquals("failed",lost.str("state")); assertEquals("lost",lost.str("code")); assertEquals(0L,lost.long("sent"))
    }
}
