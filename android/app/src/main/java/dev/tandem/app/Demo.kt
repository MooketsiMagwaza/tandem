package dev.tandem.app

import kotlinx.serialization.json.*
import kotlin.math.*
import kotlin.random.Random

fun label(state: String?) = when (state) {
    "needs" -> "Needs you"
    "work" -> "Working"
    "idle" -> "Idle"
    "done" -> "Done"
    "failed" -> "Failed"
    else -> "—"
}

class Demo(private val random: Random = Random.Default, private val now: Long = System.currentTimeMillis()) {
    private var cpu = 24.0
    private var temp = 54.0
    private var mem = 12.6
    private var net = 3.2
    private var battery = 87
    var charging = true
    var heavy = false
    private var tick = 0
    private var state = "needs"
    private var activity = "Wants to run a database migration"
    private val titles = listOf("Fix login redirect","Write API tests","Tidy up the docs","Portfolio animations","Refactor the parser")
    private val log = mutableListOf("Asked to run a command","Edited session.ts","Found the redirect loop","Started")
    fun history(hours: Int): Feed {
        feed = feed.copy(day=past(hours))
        return feed
    }
    private fun past(hours: Int): Obj {
        val step = hours*75000L
        val start = now/step*step-47*step
        val runs = listOf(Triple(3.0,9.0,4),Triple(20.0,27.0,3),Triple(33.0,41.0,1),Triple(38.5,43.0,2),Triple(44.0,48.0,0))
        return frame("history") {
            put("start",start)
            put("step_ms",step)
            put("hours",hours)
            put("runs",buildJsonArray { for ((a,b,i) in runs) add(buildJsonObject {
                put("title",titles[i])
                put("tool",if (i==2 || i==3) "codex" else "claude")
                put("start",start+(a*step).toLong())
                if (b<48) put("end",start+(b*step).toLong()) else put("end",JsonNull)
            }) })
            for ((k,key) in listOf("cpu","mem","temp","battery","net","power").withIndex()) put(key,buildJsonArray { repeat(48) { i ->
                val busy = runs.any { i>=it.first && i<it.second }
                val v = sin((i+2)*127.1+k*31)*43758.5
                val noise = v-floor(v)
                // The laptop slept for a while, so there is a gap.
                if (i in 13..15) add(JsonNull) else add(when (k) {
                    0 -> ((if (busy) 0.5 else 0.12)+noise*(if (busy) 0.38 else 0.14)).coerceIn(0.03,0.96)*100
                    1 -> 48+(if (busy) 24 else 0)+noise*7
                    2 -> 44+(if (busy) 26 else 0)+noise*8
                    3 -> 100-abs((i*4.3)%130-65)-noise*2
                    4 -> (if (busy) 2.4e6 else 2e5)+noise*noise*4e6
                    else -> (if (busy) 24 else 7)+noise*9
                }) }
            })
        }
    }
    private fun stats() = buildJsonObject {
        put("battery", buildJsonObject {
            put("level",battery)
            put("state",if (charging) "charging" else "discharging")
            put("minutes",if (charging) ((100-battery)*1.4).roundToInt()
                else (55.6*battery/100/(if (heavy) 34 else 18)*60).roundToInt())
        })
        put("cpu",cpu)
        put("cores",buildJsonArray { repeat(16) { add((cpu*random.nextDouble(0.45,1.5)).coerceIn(4.0,100.0)) } })
        put("mem_used",(mem*1e9).toLong())
        put("mem_total",15000000000L)
        put("temp",temp)
        put("net_down",(net*1e6).toLong())
        put("net_up",(net*1e6/8).toLong())
        put("disk_used",346000000000L)
        put("disk_total",464000000000L)
    }
    private fun agents() = titles.mapIndexed { i,title -> buildJsonObject {
        put("id",i.toString())
        put("title",title)
        put("project",listOf("web-shop","web-shop","notes-app","portfolio","compiler")[i])
        put("state",listOf(state,"work","work","idle","done")[i])
        put("activity",listOf(activity,"Editing auth.test.ts","Reading 14 files","Ready for your next message","Finished 14 min ago")[i])
        put("started_at",now-listOf(12,31,6,60,66)[i]*60000)
        put("updated_at",now-840000)
        put("tokens",listOf(48,126,22,91,203)[i]*1000)
        put("subagents",if (i==1) 2 else 0)
        put("tool",if (i==2) "codex" else "claude")
        put("doing",listOf("run","edit","read",null,null)[i])
        listOf(560L,1900L,410L,390L,null)[i]?.let { put("mem",it*1000000) }
        listOf(0,21,3,0,null)[i]?.let { put("cpu",it) }
        put("context",listOf(48,126,88,91,203)[i]*1000)
        if (i==2) put("window",272000)
        put("reach",listOf(null,"tmux","queue",null,"resume")[i])
        if (i==1 || i==2) put("command",buildJsonObject {
            put("text",if (i==1) "npm test -- auth" else "rg -l \"TODO\" docs")
            put("note",if (i==1) "Run the sign-in tests" else null)
            put("since",now-65000)
            put("others",if (i==1) 1 else 0)
        })
        if (i==0 && state=="needs") put("approval",buildJsonObject {
            put("id","demo-$tick")
            put("command","npm run db:migrate")
            put("summary",activity)
            put("expires_at",System.currentTimeMillis()+120000)
        })
        val entries = listOf(log,listOf("Editing auth.test.ts","Ran 34 tests, 2 failed","Started 2 subagents","Started"),
            listOf("Reading 14 files","Listed broken links","Started"),listOf("Finished its reply","Started"),
            listOf("All 212 tests passed","Started"))[i]
        val times = listOf(listOf(0,1,4,12),listOf(0,2,9,31),listOf(0,3,6),listOf(20,60),listOf(14,60))[i]
        put("log",buildJsonArray { entries.forEachIndexed { j,line -> add(buildJsonObject {
            put("at",now-(times.getOrNull(j-entries.size+times.size) ?: 0)*60000)
            put("text",line)
        }) } })
    } }
    private fun processes() = listOf("Claude","Chromium","rust-analyzer","Node","Docker","Hyprland","Codex","Terminal","cargo build").mapIndexed { i,name ->
        buildJsonObject {
            put("name",name)
            put("detail",listOf("4 sessions","31 processes","code editor helper","dev server","3 containers","desktop","1 session","6 windows","compiling")[i])
            val weight = listOf(0.27,0.2,0.14,0.11,0.08,0.06,0.05,0.03,if (heavy) 0.62 else 0.0)[i]
            put("cpu",weight*cpu*(if (heavy && i!=8) 0.36 else 1.0)*random.nextDouble(0.75,1.12))
            put("mem",(listOf(2.1,3.4,1.9,1.2,1.4,0.3,0.6,0.2,if (heavy) 1.6 else 0.1)[i]*1e9).toLong())
        }
    }
    var feed = Feed(laptop=buildJsonObject { put("name","Demo laptop"); put("version","0.3.0-rc.1"); put("threads",16) },
        stats=stats(),agents=agents(),procs=processes(),day=past(24),online=true,demo=true,sharing="reply",
        limits=listOf(Triple("claude","5 hours",48),Triple("claude","Week",27),Triple("codex","5 hours",36),Triple("codex","Week",12)).map { (tool,name,used) -> buildJsonObject {
            put("tool",tool); put("name",name); put("used",used); put("at",now); put("plan",if (tool=="claude") "Pro" else "Plus"); put("resets_at",now+(if (name=="Week") 300000000L else 7500000L))
        } },
        playing=buildJsonObject { put("app","spotify"); put("title","Tidal pools"); put("artist","Nora Vale"); put("playing",true) },heard=true,
        tools=buildJsonObject { for (t in listOf("claude","codex")) put(t,buildJsonObject { put("installed",true) }) })
    init {
        val keys = listOf("batt","cpu","mem","temp","net","disk")
        feed = feed.copy(history=List(6) { k ->
            val b = requireNotNull(feed.stats.level(k))
            List(48) { i -> when (k) {
                0 -> (b-(47-i)*0.006).coerceIn(0.0,1.0)
                5 -> b
                else -> (b+sin(i*0.7+keys[k].length)*0.1*random.nextDouble(0.3,1.3)).coerceIn(0.05,1.0)
            } }
        })
    }
    private fun line(who: String,text: String,note: String? = null) = buildJsonObject {
        put("at",now); put("who",who); put("text",text); put("note",note)
    }
    private val talks = listOf(
        listOf(line("you","People get sent back to the login page after signing in. Can you find out why?"),
            line("tool","Read a file","src/session.ts"),
            line("agent","Found it. The session cookie is set **after** the redirect, so the next page never sees it. I moved it into `createSession()`."),
            line("agent","The sessions table needs one new column. Can I run the migration?")),
        listOf(line("you","Write tests for the sign-in API"),line("tool","Started 2 subagents"),
            line("agent","I’m covering the happy path, wrong passwords and expired links first."),
            line("tool","Ran a command","npm test -- auth"),
            line("agent","32 of 34 pass. The two that fail are about expired links:\n```\nexpected 410, got 200\n```\nThat looks like a real bug, so I’ll fix the code and not the test.")),
        listOf(line("you","Tidy up the docs"),line("tool","Ran a command","rg -l \"TODO\" docs"),
            line("agent","14 pages still have open notes. I’ll start with the ones people read most.")),
        listOf(line("you","Make the page transitions calmer"),line("agent","Done. They now share one spring, and they stop when reduced motion is on.")),
        listOf(line("you","Split the parser into smaller files"),line("agent","All 212 tests pass. The public API is the same.")))
    fun openTalk(id: String): Feed {
        feed = feed.copy(talk=Talk(id,talks.getOrNull(id.toIntOrNull() ?: -1).orEmpty()))
        return feed
    }
    fun tell(words: String): Feed {
        feed = feed.copy(talk=feed.talk?.let { it.copy(items=it.items.orEmpty()+line("you",words)+line("agent","On it. I’ll fold that into this run.")) })
        return feed
    }
    fun event(name: String): String {
        val message = when (name) {
            "plug" -> {
                charging = !charging
                if (charging) "Charger connected" else "On battery"
            }
            "load" -> {
                heavy = !heavy
                if (heavy) "CPU is climbing: cargo build" else "Build stopped"
            }
            else -> {
                state = "needs"
                activity = "Wants to run a database migration"
                "Fix login redirect needs you"
            }
        }
        feed = feed.copy(agents=agents())
        step()
        return message
    }
    fun decide(allow: Boolean): Feed {
        state = if (allow) "work" else "idle"
        activity = if (allow) "Running the migration" else "You denied the command"
        log.add(0,if (allow) "You approved the command" else activity)
        feed = feed.copy(agents=agents())
        return feed
    }
    fun step(): Feed {
        tick++
        cpu = (cpu+((if (heavy) 91 else 26)-cpu)*0.4+random.nextDouble(-5.0,5.0)).coerceIn(4.0,99.0)
        temp += ((if (heavy) 88 else 54)-temp)*0.18+random.nextDouble(-0.8,0.8)
        mem = (mem+random.nextDouble(-0.12,0.12)+(if (heavy) 0.05 else -0.01)).coerceIn(11.8,14.2)
        net = (net+random.nextDouble(-1.2,1.2)).coerceIn(0.3,11.0)
        if (tick%5==0) battery = (battery+if (charging) 1 else -1).coerceIn(5,100)
        feed = feed.update(frame("stats") { put("stats",stats()) },System.currentTimeMillis()).copy(procs=processes())
        return feed
    }
}

internal fun demoNetwork(): DeviceNetwork {
    val net = DeviceNetwork { false }
    net.receive(parse("""{"event":"roster","me":{"name":"Pixel","kind":"phone","id":"HM72"},"peers":[{"name":"OnePlus","kind":"phone","id":"NW28"},{"name":"Studio","kind":"pc","id":"VC19"}]}""")!!)
    net.choose(net.peers.first())
    net.receive(parse("""{"event":"message","from":{"name":"OnePlus","kind":"phone","id":"NW28"},"text":"Here’s the guide for the server.\nhttps://example.org/setup"}""")!!)
    return net
}
