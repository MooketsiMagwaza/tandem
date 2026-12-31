package dev.tandem.app

import android.Manifest.permission.*
import android.app.NotificationManager
import android.content.*
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.media.AudioManager
import android.os.Build
import android.os.Build.VERSION.SDK_INT
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.roundToInt
import kotlinx.coroutines.*
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.toRequestBody

/** A request that cannot be carried out. The laptop explains [code] in its own words. */
class Refused(val code: String): Exception(code)

/** One thing the phone can share. [needs] must all be granted; [extra] makes it nicer but can be refused. */
data class Feature(val key: String,val title: String,val why: String,val needs: List<String> = emptyList(),
                   val extra: List<String> = emptyList(),val listener: Boolean = false)
val features = listOf(
    Feature("notifications","Notifications","See and answer this phone’s notifications on your laptop. What they say goes to your laptop and nowhere else.",listener=true),
    Feature("messages","Text messages","Read and send SMS from your laptop. Your carrier’s usual rates apply.",listOf(READ_SMS,SEND_SMS),listOf(READ_CONTACTS)),
    Feature("calls","Calls","See who is calling, answer or decline, and look through recent calls. The sound stays on the phone.",
        listOf(READ_PHONE_STATE,READ_CALL_LOG,ANSWER_PHONE_CALLS,CALL_PHONE),listOf(READ_CONTACTS)),
    Feature("photos","Photos","Browse recent photos from your laptop. Each one is sent only when you look at it.",
        listOf(if (SDK_INT>=33) READ_MEDIA_IMAGES else READ_EXTERNAL_STORAGE),if (SDK_INT>=34) listOf(READ_MEDIA_VISUAL_USER_SELECTED) else emptyList()),
    Feature("media","Now playing","Show and control what this phone plays.",listener=true),
    Feature("dnd","Do Not Disturb","Switch it from your laptop.",listener=true),
    Feature("volume","Volume","Change media and ringer volume from your laptop."),
    Feature("clipboard","Clipboard","Copy on one, paste on the other."),
    Feature("files","Files","Send files both ways. They land in Download/Tandem.")
)
fun ability(on: Boolean,supported: Boolean,ready: Boolean) = when {
    !supported -> "unsupported"
    !on -> "off"
    !ready -> "needs_permission"
    else -> "on"
}
fun Context.granted(p: String) = checkSelfPermission(p)==PackageManager.PERMISSION_GRANTED
fun Context.listens() = sys<NotificationManager>().isNotificationListenerAccessGranted(ComponentName(this,Mirror::class.java))
fun Tandem.shares(f: Feature): String {
    val ready = (!f.listener || listens()) && (f.needs.all(::granted) ||
        // "Selected photos" is an answer too: the laptop sees those and no others.
        f.key=="photos" && SDK_INT>=34 && granted(READ_MEDIA_VISUAL_USER_SELECTED))
    val supported = f.key !in listOf("messages","calls") || packageManager.hasSystemFeature(PackageManager.FEATURE_TELEPHONY)
    return ability(prefs.getBoolean("share:${f.key}",true),supported,ready)
}
/** Keeps a text inside the protocol's 16 KiB, without cutting a character in half. */
fun clip(text: CharSequence?,max: Int = 5000): String? {
    val s = text?.toString() ?: return null
    if (s.length<=max) return s
    return s.take(if (s[max-1].isHighSurrogate()) max-1 else max).trimEnd()+"…"
}
fun sha256(bytes: ByteArray) = MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

/** Everything this phone shares with the laptop, and everything it may ask of it. */
class PhoneLink(private val app: Tandem,base: OkHttpClient) {
    val scope = CoroutineScope(SupervisorJob()+Dispatchers.Main.immediate)
    /** One at a time, so an update never overtakes the notification it belongs to. */
    @OptIn(ExperimentalCoroutinesApi::class) val inOrder = Dispatchers.IO.limitedParallelism(1)
    val client: OkHttpClient = base.newBuilder().writeTimeout(30,TimeUnit.SECONDS).readTimeout(30,TimeUnit.SECONDS).build()
    private val waiting = ConcurrentHashMap<String,CompletableDeferred<Obj>>()
    private val uploaded = ConcurrentHashMap<String,Long>()
    private var told: Obj? = null
    private var controlsTold: Obj? = null
    private var running = false
    val messages = Messages(app,this)
    val calls = Calls(app,this)
    val photos = Photos(app,this)
    val files = Files(app,this)

    private val changes = object: BroadcastReceiver() {
        override fun onReceive(c: Context,i: Intent) {
            if (i.action==Intent.ACTION_POWER_CONNECTED || i.action==Intent.ACTION_POWER_DISCONNECTED) {
                app.sendStats()
                // The estimate takes the phone a few seconds.
                scope.launch { delay(8000); app.sendStats() }
            } else tellControls()
        }
    }
    fun start() {
        told = null
        controlsTold = null
        uploaded.clear()
        if (!running) {
            running = true
            app.registerReceiver(changes,IntentFilter().apply {
                addAction(Intent.ACTION_POWER_CONNECTED)
                addAction(Intent.ACTION_POWER_DISCONNECTED)
                addAction("android.media.VOLUME_CHANGED_ACTION")
                addAction(AudioManager.RINGER_MODE_CHANGED_ACTION)
                addAction(NotificationManager.ACTION_INTERRUPTION_FILTER_CHANGED)
            },Context.RECEIVER_NOT_EXPORTED)
        }
        refresh()
        tellControls()
        Mirror.live?.sendAll()
        calls.repeat()
    }
    fun forget() {
        scope.coroutineContext.cancelChildren()
        files.rows.clear()
        files.queue.clear()
        stop()
    }
    fun stop() {
        files.messages.clear()
        waiting.values.forEach { it.completeExceptionally(Refused("offline")) }
        waiting.clear()
        messages.stop()
        calls.stop()
        if (running) app.unregisterReceiver(changes)
        running = false
    }
    /** After a permission or a switch changed. */
    fun refresh(force: Boolean = false) {
        if (!running) return
        val states = features.associate { it.key to app.shares(it) }
        if (states["messages"]=="on") messages.start() else messages.stop()
        if (states["calls"]=="on") calls.start() else calls.stop()
        val now = frame("capabilities") {
            put("features",buildJsonObject {
                states.forEach { (k,v) -> put(k,v) }
                // Keep photos=on for older desktops, but explain an empty selection to newer ones.
                val selected = states["photos"]=="on" && SDK_INT>=34 &&
                    !app.granted(READ_MEDIA_IMAGES) && app.granted(READ_MEDIA_VISUAL_USER_SELECTED)
                put("photos_selected",if (selected) "on" else "off")
                put("dismiss",if (states["notifications"]=="on" && app.prefs.getBoolean("dismiss",false)) "on" else "off")
                put("ring","on")
            })
        }
        if ((force || now!=told) && app.send(now)) told = now
        Mirror.live?.settingsChanged()
    }
    fun on(key: String) = app.shares(features.first { it.key==key })=="on"

    fun handle(m: Obj) {
        val req = m["req"] ?: return
        scope.launch {
            val answer = try {
                val data = withContext(Dispatchers.IO) { perform(m) }
                frame("result") { put("req",req); put("ok",true); put("data",data) }
            } catch (e: Exception) {
                if (e is CancellationException) throw e
                val code = when (e) {
                    is Refused -> e.code
                    is SecurityException -> "needs_permission"
                    else -> "failed"
                }
                if (code=="needs_permission" || code=="not_allowed") refresh()
                frame("result") { put("req",req); put("ok",false); put("code",code); put("message",code.replace('_',' ')) }
            }
            app.send(answer)
        }
    }
    private suspend fun perform(m: Obj): JsonElement {
        val action = m.str("action") ?: throw Refused("bad_request")
        val key = when (action) {
            "notification_action","notification_dismiss" -> "notifications"
            "threads","messages","send_message" -> "messages"
            "call_log","call","dial" -> "calls"
            "photos","photo" -> "photos"
            "offer_file","chat_text" -> "files"
            "media","volume","dnd","clipboard" -> action
            "ring" -> null
            else -> throw Refused("bad_request")
        }
        if (key!=null) when (app.shares(features.first { it.key==key })) {
            "on" -> Unit
            "needs_permission" -> throw Refused("needs_permission")
            else -> throw Refused("not_allowed")
        }
        val before = m.long("before")
        val limit = (m.long("limit") ?: 50).toInt()
        return when (action) {
            "notification_action" -> { mirror().act(need(m,"id"),need(m,"action_id"),m.str("reply")); JsonNull }
            "notification_dismiss" -> {
                // Older hosts forwarded popup expiry as a dismissal. Require an
                // explicit action from the Connect panel as well as local opt-in.
                if (!app.prefs.getBoolean("dismiss",false) || m.flag("explicit")!=true) throw Refused("not_allowed")
                mirror().dismiss(need(m,"id"))
                JsonNull
            }
            "threads" -> messages.threads(before,limit.coerceIn(1,50))
            "messages" -> messages.history(need(m,"thread_id"),before,limit.coerceIn(1,50))
            "send_message" -> { messages.write(need(m,"address"),need(m,"text")); JsonNull }
            "call_log" -> calls.log(before,limit.coerceIn(1,100))
            "call" -> { calls.act(need(m,"do")); JsonNull }
            "dial" -> { calls.dial(need(m,"number")); JsonNull }
            "photos" -> photos.recent(before,limit.coerceIn(1,200))
            "photo" -> photos.open(need(m,"id"))
            "media" -> { mirror().media(need(m,"do"),m.long("position_ms")); JsonNull }
            "volume" -> { volume(need(m,"stream"),m.long("level") ?: throw Refused("bad_request")); JsonNull }
            "dnd" -> { quiet(m.flag("on") ?: throw Refused("bad_request")); JsonNull }
            "ring" -> {
                withContext(Dispatchers.Main) { if (m.flag("on")==false) app.signals.silence() else app.signals.ring() }
                JsonNull
            }
            "chat_text" -> {
                val text = need(m,"text")
                if (text.isBlank() || text.toByteArray().size>16000) throw Refused("bad_request")
                withContext(Dispatchers.Main) {
                    if (!running || !on("files")) throw Refused("offline")
                    files.rememberText(text,false)
                }
                JsonNull
            }
            "clipboard" -> { files.paste(m); JsonNull }
            else -> { files.receive(need(m,"transfer_id"),need(m,"name"),m.long("size") ?: throw Refused("bad_request"),m.str("mime")); buildJsonObject { put("receipt",true) } }
        }
    }
    private fun need(m: Obj,key: String) = m.str(key)?.takeIf { it.isNotEmpty() } ?: throw Refused("bad_request")
    private fun mirror() = Mirror.live ?: throw Refused("needs_permission")

    private val audio get() = app.sys<AudioManager>()
    private fun level(stream: Int): Int {
        val low = audio.getStreamMinVolume(stream)
        val high = audio.getStreamMaxVolume(stream)
        return if (high<=low) 0 else ((audio.getStreamVolume(stream)-low)*100.0/(high-low)).roundToInt().coerceIn(0,100)
    }
    private fun volume(stream: String,percent: Long) {
        val id = when (stream) {
            "media" -> AudioManager.STREAM_MUSIC
            "ring" -> AudioManager.STREAM_RING
            else -> throw Refused("bad_request")
        }
        if (percent !in 0..100) throw Refused("bad_request")
        val low = audio.getStreamMinVolume(id)
        audio.setStreamVolume(id,low+((audio.getStreamMaxVolume(id)-low)*percent/100.0).roundToInt(),0)
    }
    private fun quiet(on: Boolean) {
        val filter = if (on) NotificationManager.INTERRUPTION_FILTER_PRIORITY else NotificationManager.INTERRUPTION_FILTER_ALL
        val manager = app.sys<NotificationManager>()
        if (manager.isNotificationPolicyAccessGranted) manager.setInterruptionFilter(filter)
        else mirror().requestInterruptionFilter(filter)
    }
    private fun tellControls() {
        val now = frame("controls") {
            put("source","phone")
            put("volume_media",level(AudioManager.STREAM_MUSIC))
            put("volume_ring",level(AudioManager.STREAM_RING))
            put("dnd",app.sys<NotificationManager>().currentInterruptionFilter>NotificationManager.INTERRUPTION_FILTER_ALL)
        }
        if (now!=controlsTold && on("volume") && app.send(now)) controlsTold = now
    }

    /** Asks the laptop to do something and waits for its answer. */
    suspend fun ask(action: String,body: JsonObjectBuilder.()->Unit = {}): Obj {
        val req = UUID.randomUUID().toString()
        val answer = CompletableDeferred<Obj>()
        waiting[req] = answer
        try {
            if (!app.send(frame("laptop_do") { put("req",req); put("action",action); body() })) throw Refused("offline")
            val m = withTimeoutOrNull(15000) { answer.await() } ?: throw Refused("timeout")
            if (m.flag("ok")!=true) throw Refused(m.str("code") ?: "failed")
            return m
        } finally { waiting.remove(req) }
    }
    fun result(m: Obj) { m.str("req")?.let { waiting[it]?.complete(m) } }
    /** Asks without needing the answer. Says so when it did not work. */
    fun tell(action: String,done: String? = null,body: JsonObjectBuilder.()->Unit = {}) {
        scope.launch {
            try {
                ask(action,body)
                done?.let(app::say)
            } catch (e: Refused) { app.say(sorry(e.code)) }
        }
    }
    fun sorry(code: String) = when (code) {
        "offline" -> "Laptop offline"
        "not_allowed" -> "Your laptop doesn’t allow that"
        "timeout" -> "Your laptop didn’t answer"
        "too_large" -> "That’s too big to send"
        else -> "That didn’t work"
    }

    fun request(path: String): Request.Builder {
        val (request,token) = app.door(path) ?: throw Refused("offline")
        return request.newBuilder().header("Authorization","Bearer $token")
    }
    /** Hands the laptop a picture and returns the reference that messages carry in its place. */
    fun blob(bytes: ByteArray,mime: String): Obj? {
        if (bytes.isEmpty() || bytes.size>20 shl 20) return null
        val hash = sha256(bytes)
        val now = System.currentTimeMillis()
        try {
            if (now-(uploaded[hash] ?: 0)>300000) {
                val there = client.newCall(request("/v1/blob/$hash").head().build()).execute().use { it.isSuccessful }
                if (!there) client.newCall(request("/v1/blob/$hash").put(bytes.toRequestBody(mime.toMediaType())).build())
                    .execute().use { if (!it.isSuccessful) return null }
                uploaded[hash] = now
            }
        } catch (_: IOException) { return null } catch (_: Refused) { return null }
        return buildJsonObject { put("hash",hash); put("mime",mime); put("size",bytes.size) }
    }
    fun blob(picture: Bitmap?,max: Int,photo: Boolean = false): Obj? {
        if (picture==null || picture.width<1 || picture.height<1) return null
        val ratio = max.toDouble()/maxOf(picture.width,picture.height)
        // A bitmap from another app can live in graphics memory, which cannot be compressed directly.
        val plain = if (picture.config==Bitmap.Config.HARDWARE) picture.copy(Bitmap.Config.ARGB_8888,false) else picture
        val small = if (ratio<1) Bitmap.createScaledBitmap(plain,(picture.width*ratio).toInt().coerceAtLeast(1),
            (picture.height*ratio).toInt().coerceAtLeast(1),true) else plain
        val out = ByteArrayOutputStream()
        small.compress(if (photo) Bitmap.CompressFormat.JPEG else Bitmap.CompressFormat.PNG,82,out)
        return blob(out.toByteArray(),if (photo) "image/jpeg" else "image/png")
    }
}
