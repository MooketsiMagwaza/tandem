package dev.tandem.app

import android.app.*
import android.content.*
import android.os.*
import android.security.keystore.*
import android.util.Base64
import androidx.compose.runtime.*
import java.io.IOException
import java.net.Proxy
import java.security.KeyStore
import java.util.concurrent.TimeUnit
import javax.crypto.*
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody
import okio.ByteString

private class Vault(private val prefs: SharedPreferences) {
    private val alias = "tandem.v1"
    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    fun save(host: String, name: String, token: String, limited: Boolean) {
        val key = KeyGenerator.getInstance("AES","AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE,key)
        cipher.updateAAD(host.toByteArray())
        val sealed = cipher.iv + cipher.doFinal(token.toByteArray())
        check(prefs.edit().putString("host",host).putString("name",name).putBoolean("limited",limited)
            .putString("sealed",Base64.encodeToString(sealed,Base64.NO_WRAP)).commit())
    }
    fun read(host: String): String {
        val bytes = Base64.decode(prefs.getString("sealed",null),Base64.NO_WRAP)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE,store().getKey(alias,null),GCMParameterSpec(128,bytes,0,12))
        cipher.updateAAD(host.toByteArray())
        return cipher.doFinal(bytes,12,bytes.size-12).decodeToString()
    }
    fun clear() {
        prefs.edit().clear().commit()
        runCatching { store().deleteEntry(alias) }
    }
}

data class Message(val agent: String,val text: String,val problem: String? = null)
private val problems = mapOf("no_way_in" to "It can’t be reached from here","answer_first" to "Answer its question first",
    "gone" to "This agent has ended","not_allowed" to "Your laptop doesn’t allow replies","bad_request" to "That message is too long")

class Tandem : Application() {
    val prefs by lazy { getSharedPreferences("connection",MODE_PRIVATE) }
    val look by lazy { getSharedPreferences("look",MODE_PRIVATE) }
    private val vault by lazy { Vault(prefs) }
    private val main = Handler(Looper.getMainLooper())
    private val client = OkHttpClient.Builder().proxy(Proxy.NO_PROXY)
        .followRedirects(false).followSslRedirects(false).retryOnConnectionFailure(false)
        .connectTimeout(8,TimeUnit.SECONDS).readTimeout(10,TimeUnit.SECONDS).build()
    internal val network = DeviceNetwork(::send)
    val terminal by lazy { TerminalLink(this,client) }
    val link by lazy { PhoneLink(this,client) }
    val remote by lazy { Remote(this) }
    /** What each usage meter showed last, so it does not start from nothing whenever its page comes back. */
    val meters = HashMap<String,Float>()
    val board by lazy { Board(this) }
    /** What this phone plays, and the cover of what the laptop plays. */
    var mine by mutableStateOf<Track?>(null)
    var cover by mutableStateOf<Pair<String,android.graphics.Bitmap>?>(null)
    /** A request to the paired laptop, and the token that goes with it. */
    fun door(path: String): Pair<Request,String>? {
        if (limited) return null
        val h = host ?: return null
        val token = runCatching { vault.read(h) }.getOrNull() ?: return null
        return Request.Builder().url(url(h).resolve(path)!!).build() to token
    }
    private var socket: WebSocket? = null
    private var pairing: Call? = null
    private var received = 0L
    private var sent = -5000L
    private var pingAt = -15000L
    private var attempt = 0
    /** How many times in a row the laptop turned the saved pairing down. */
    private var refusals = 0
    private var next = 0L
    private var historyAt = 0L
    private var savedAt = 0L
    private var glanceAt = 0L
    var visible by mutableStateOf(false)
    var service by mutableStateOf(false)
    var feed by mutableStateOf(Feed())
    var demo by mutableStateOf(false)
    var host by mutableStateOf<String?>(null)
    var notice by mutableStateOf("")
    var busy by mutableStateOf(false)
    internal var vpn by mutableStateOf(VpnStatus.UNKNOWN)
    internal val limited get() = host!=null && prefs.getBoolean("limited",false)
    private val guestClient by lazy { client.newBuilder().pingInterval(15,TimeUnit.SECONDS).build() }
    var revision by mutableIntStateOf(0)
    val signals by lazy { Signals(this) }
    val stay get() = !limited && prefs.getBoolean("stay",true)
    val active get() = host != null && (visible || service && stay) && (!limited || prefs.getBoolean("network",true))
    val pending = mutableStateListOf<String>()
    /** Messages not sent yet, by agent. Kept in memory only, so leaving a page does not lose them. */
    val drafts = HashMap<String,String>()
    private var simulator: Demo? = null
    private var revoked = false
    /** The message on its way to an agent, and why the last one did not arrive. */
    var sending by mutableStateOf<Message?>(null)
    private var follow: String? = null
    fun set(key: String, value: String?) {
        prefs.edit().putString(key,value).apply()
        revision++
    }
    fun toggle(key: String, value: Boolean) {
        prefs.edit().putBoolean(key,value).apply()
        revision++
    }
    override fun onCreate() {
        super.onCreate()
        host = prefs.getString("host",null)?.takeIf(::allowed)
        if (host!=null) restore(prefs.getString("last",null),System.currentTimeMillis())?.let { feed = it }
        // Older builds persisted handshake timeouts as revocations. Retry those once on upgrade.
        revoked = prefs.getBoolean("removedByLaptop",false)
        if (prefs.contains("revoked")) prefs.edit().remove("revoked").apply()
        if (revoked) feed = feed.copy(removed=true)
        // Before 0.3 one late answer was taken for a removal. It was written down as false, and Stay connected went off with it.
        else if (prefs.contains("removedByLaptop")) prefs.edit().remove("removedByLaptop").putBoolean("stay",true).apply()
        signals.channels()
    }
    fun say(message: String) {
        notice = message
        main.removeCallbacks(clearNotice)
        main.postDelayed(clearNotice,3000)
    }
    private val clearNotice = Runnable { notice = "" }
    private fun url(host: String) = HttpUrl.Builder().scheme("http")
        .host(host.also { require(allowed(it)) }).port(8737).build()
    fun pair(raw: String, input: String) {
        if (busy || host!=null || demo) return
        val h = raw.trim()
        val c = code(input)
        if (!allowed(h) || c == null) {
            say("Check the Tailscale host and 12-character code")
            return
        }
        busy = true
        val body = buildJsonObject {
            put("code",c)
            put("name",Build.MODEL)
            put("kind","phone")
        }
        val request = Request.Builder().url(url(h).resolve("/v1/pair")!!)
            .post(body.toString().toRequestBody("application/json".toMediaType())).build()
        pairing = client.newCall(request).also { call ->
            call.enqueue(object: Callback {
                override fun onFailure(call: Call,e: IOException) = finish(null,"Cannot reach laptop")
                override fun onResponse(call: Call,response: Response) {
                    response.use {
                        val data = runCatching { parse(it.peekBody(262145).string()) }.getOrNull()
                        finish(if (it.code==200) data else null,when (it.code) {
                            403 -> "Wrong or expired code"
                            429 -> "Too many attempts"
                            else -> "Pairing failed"
                        })
                    }
                }
                private fun finish(data: Obj?, error: String) {
                    main.post {
                        if (pairing !== call) return@post
                        pairing = null
                        busy = false
                        val token = data.str("token")
                        if (token.isNullOrBlank() || data.str("device_id")==null) say(error)
                        else if (runCatching { vault.save(h,data.str("laptop_name") ?: h,token,data.flag("network_only")==true) }.isFailure) {
                            vault.clear()
                            say("Could not secure the pairing")
                        } else {
                            host = h
                            signals.refresh()
                            reconcile()
                        }
                    }
                }
            })
        }
    }
    fun tryDemo() {
        if (busy || host != null) return
        demo = true
        simulator = Demo()
        feed = simulator!!.feed
        reconcile()
    }
    fun simulate(event: String) {
        val sim = simulator ?: return
        say(sim.event(event))
        feed = sim.feed
    }
    fun forget() {
        link.forget()
        client.dispatcher.cancelAll()
        cover = null
        meters.clear()
        network.reset()
        toggle("network",false)
        host = null
        pending.clear()
        drafts.clear()
        demo = false
        simulator = null
        page = 0
        feed = Feed()
        follow = null
        sending = null
        revoked = false
        attempt = 0
        refusals = 0
        next = 0
        historyAt = 0
        vault.clear()
        terminal.forget()
        signals.reset()
        reconcile()
    }
    fun reconcile() {
        main.removeCallbacks(tick)
        if (visible && stay && host != null && !service && !revoked) {
            try {
                startForegroundService(Intent(this,LinkService::class.java))
            } catch (_: RuntimeException) {
                say("Stay connected unavailable. Reopen Tandem.")
            }
        }
        if (!stay || host == null || revoked) stopService(Intent(this,LinkService::class.java))
        // Trying starts now, so that is where patience is counted from.
        if (active && !demo && !feed.online && socket==null) feed = feed.copy(lost=System.currentTimeMillis())
        if (feed.online) topics()
        if (!active || revoked) {
            disconnect()
            if (demo && visible) main.postDelayed(tick,1400)
        } else tick.run()
    }
    private val tick = object: Runnable {
        override fun run() {
            if (demo && visible) {
                simulator?.let { feed = it.step() }
                main.postDelayed(this,1400)
                return
            }
            if (!active || revoked) return
            val now = SystemClock.elapsedRealtime()
            if (socket == null && now >= next) connect(now)
            if (socket != null && (!limited || !feed.online) && now-received >= 45000) failed()
            if (feed.online && !limited) {
                if (now-sent >= maxOf(5000L,feed.rates.long("phone") ?: 30000L)) {
                    sendStats()
                }
                if (visible && page==3 && now-historyAt>=60000) askHistory()
                // Out of sight, one reading a minute is enough for the widget and the alerts.
                if (!visible && now-glanceAt>=60000) { glanceAt = now; topics(true) }
                if (now-savedAt>=30000) keep()
                if (now-received >= 15000 && now-pingAt>=15000) {
                    pingAt = now
                    send(frame("ping"))
                }
            }
            if (!limited) signals.check()
            main.postDelayed(this,1000)
        }
    }
    fun sendStats() {
        sent = SystemClock.elapsedRealtime()
        send(frame("phone_stats") { put("phone",phone()) })
    }
    /** The page in front. Only what it shows is asked for. */
    var page = 0
        set(value) {
            if (field==value) return
            field = value
            topics()
            if (value==3) askHistory()
        }
    /** How many hours the Day page covers. */
    var span by mutableIntStateOf(24)
        private set
    fun look(hours: Int) { span = hours; askHistory() }
    private fun askHistory() {
        if (demo) { simulator?.let { feed = it.history(span) }; return }
        historyAt = SystemClock.elapsedRealtime()
        send(frame("get_history") { put("hours",span) })
    }
    private fun topics(glance: Boolean=false) {
        if (!demo) send(frame("subscribe") { put("topics",buildJsonArray {
            add("agents")
            if (visible || glance) add("stats")
            if (visible && page==2) add("procs")
        }) })
    }
    /** Remembers the numbers on screen, so the next start has something to show before the laptop answers. */
    private fun keep() {
        savedAt = SystemClock.elapsedRealtime()
        if (host!=null) feed.snapshot()?.let { prefs.edit().putString("last",it.toString()).apply() }
    }
    fun retryNow() {
        if (demo || host==null || revoked || socket!=null && feed.online) return
        socket?.cancel()
        socket = null
        attempt = 0
        next = 0
        feed = feed.copy(lost=System.currentTimeMillis(),refused=false)
        reconcile()
    }
    private fun disconnect() {
        if (feed.online) keep()
        if (!active) {
            prefs.edit().remove("offline").apply()
            signals.pause()
        }
        socket?.cancel()
        socket = null
        pending.clear()
        sending?.takeIf { it.problem==null }?.let { sending = it.copy(problem="Connection lost. Check if it arrived.") }
        network.reset()
        link.stop()
        if (feed.online) {
            feed = feed.copy(online=false,playing=null,heard=false,lost=System.currentTimeMillis())
            remote.show(null,null)
            signals.refresh()
        }
        signals.silence()
    }
    private fun failed(status: Int = 0) {
        disconnect()
        refusals = if (status == 4401) refusals+1 else 0
        when (answer(status,refusals)) {
            Answer.Removed -> {
                revoked = true
                toggle("removedByLaptop",true)
                toggle("stay",false)
                feed = feed.copy(removed=true)
                stopService(Intent(this,LinkService::class.java))
            }
            Answer.Refused -> {
                feed = feed.copy(refused=true)
                next = SystemClock.elapsedRealtime()+REFUSED
            }
            Answer.Lost -> next = SystemClock.elapsedRealtime()+retry(attempt++)
        }
    }
    private fun connect(now: Long) {
        val h = host ?: return
        val token = runCatching { vault.read(h) }.getOrNull()
        if (token == null) {
            if (attempt == 0) say("Unlock your phone to retry the saved pairing.")
            return failed()
        }
        received = now
        val guest = limited
        val request = Request.Builder().url(url(h).resolve(if (guest) "/v1/network" else "/v1/ws")!!).build()
        val transport = if (guest) guestClient else client
        socket = transport.newWebSocket(request,object: WebSocketListener() {
            override fun onOpen(ws: WebSocket,response: Response) {
                if (guest) {
                    ws.send(buildJsonObject { put("token",token) }.toString())
                    return
                }
                ws.send(frame("hello") {
                    put("token",token)
                    put("protocol",1)
                    put("client","phone")
                    put("can_approve",true)
                }.toString())
            }
            override fun onMessage(ws: WebSocket,text: String) {
                val m = parse(text)
                main.post {
                    if (socket !== ws) return@post
                    received = SystemClock.elapsedRealtime()
                    if (m==null) failed()
                    else if (guest) {
                        if (!feed.online) {
                            if (m.flag("ok")!=true) return@post failed(4401)
                            feed = Feed(online=true)
                            attempt=0
                            refusals=0
                        } else network.receive(m)
                    } else receive(m)
                }
            }
            override fun onMessage(ws: WebSocket,bytes: ByteString) = end(ws,0)
            override fun onClosing(ws: WebSocket,code: Int,reason: String) = end(ws,code)
            override fun onFailure(ws: WebSocket,t: Throwable,response: Response?) = end(ws,0)
            private fun end(ws: WebSocket,status: Int) {
                main.post { if (socket === ws) failed(status) }
            }
        })
    }
    private fun receive(m: Obj) {
        if (!active) return
        if (!feed.online && m.str("type")!="welcome") return
        if (m.str("type") == "welcome") {
            if (m.long("protocol")!=1L) {
                say("Incompatible laptop protocol")
                return failed()
            }
            attempt = 0
            refusals = 0
            historyAt = 0
            sent = 0
        }
        val previous = feed
        feed = feed.update(m,System.currentTimeMillis())
        when (m.str("type")) {
            "network" -> if (prefs.getBoolean("network",false)) m.obj("data")?.let {
                network.receive(it)
                if (it.str("event")=="message" && visible) say("New message in Devices")
            }
            "ring" -> signals.ring()
            "phone_do" -> link.handle(m)
            "result" -> link.result(m)
            "transfer_cancel" -> link.files.cancel(m.str("id"))
            "media" -> if (m.str("source")=="laptop") remote.update(feed.playing)
            "stats" -> if (!visible) topics()
            "welcome" -> {
                topics(true)
                if (page==3) askHistory()
                link.start()
                if (prefs.getBoolean("network",false)) network.open(true)
                follow?.let(::openTalk)
            }
            "said" -> sending?.takeIf { it.agent==m.str("id") }?.let {
                sending = if (m.flag("ok")==true) null else it.copy(problem=problems[m.str("code")] ?: "Could not send it")
            }
            // Or it would be asked for again after the next lost connection.
            "sharing" -> if (feed.sharing=="off") { follow = null; sending = null }
            "error" -> say(if (m.str("code")=="not_allowed") "Your laptop doesn’t allow that" else "Laptop error · "+(m.str("code") ?: "—"))
            "decided" -> say(when (m.str("decision")) {
                "allow" -> "Approved. Back to work."
                "deny" -> "Denied"
                else -> "It was answered or ran out before this arrived"
            })
            "agents" -> {
                pending.retainAll(feed.agents.orEmpty().mapNotNull { it.obj("approval").str("id") }.toSet())
                signals.agents(previous.agents,feed.agents)
            }
        }
        if (previous !== feed && m.str("type") in listOf("welcome","agents","stats","decided")) signals.refresh()
    }
    /** Follows one agent's conversation until [closeTalk]. It opens again after a lost connection. */
    fun openTalk(id: String) {
        follow = id
        sending = null
        feed = feed.copy(talk=Talk(id))
        if (demo) simulator?.let { feed = it.openTalk(id) }
        else send(frame("thread_open") { put("id",id) })
    }
    fun closeTalk() {
        follow = null
        sending = null
        feed = feed.copy(talk=null)
        if (!demo) send(frame("thread_close"))
    }
    fun tell(id: String,text: String) {
        val words = text.trim()
        if (words.isEmpty() || sending?.problem==null && sending!=null) return
        sending = Message(id,words)
        if (demo) main.postDelayed({
            sending = null
            simulator?.let { feed = it.tell(words) }
        },700)
        else if (!send(frame("agent_say") { put("id",id); put("text",words) })) sending = Message(id,words,"Laptop offline")
    }
    fun send(m: Obj): Boolean {
        // A guest socket can only send a targeted note, never a phone command.
        if (limited && (m.str("type")!="network" || m.str("action")!="send")) return false
        val raw = if (limited) buildJsonObject {
            put("to",m.str("to"))
            put("text",m.str("text"))
        }.toString() else m.toString()
        return active && feed.online && raw.toByteArray().size<=262144 && socket?.send(raw)==true
    }
    fun decide(a: Obj, allow: Boolean) {
        val id = a.str("id") ?: return
        val live = feed.agents?.firstOrNull { it.obj("approval")==a && it.str("state")=="needs" }
        if (!visible || id.isBlank() || live==null || (a.long("expires_at") ?: 0)<=System.currentTimeMillis() ||
            allow && !a.approvable(System.currentTimeMillis()) || id in pending) {
            say("Request unavailable")
            return
        }
        if (demo) {
            simulator?.let {
                feed = it.decide(allow)
                say(if (allow) "Approved. Back to work." else "Denied")
            }
        } else if (send(frame("decide") {
            put("approval_id",id)
            put("decision",if (allow) "allow" else "deny")
        })) {
            pending.add(id)
            say("Decision sent")
        } else say("Laptop offline")
    }
}
