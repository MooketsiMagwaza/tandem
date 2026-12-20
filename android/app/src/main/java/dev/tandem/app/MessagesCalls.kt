package dev.tandem.app

import android.app.Activity
import android.app.PendingIntent
import android.content.*
import android.database.ContentObserver
import android.database.Cursor
import android.media.AudioManager
import android.net.Uri
import android.os.*
import android.provider.*
import android.telecom.TelecomManager
import android.telephony.*
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

private val dialable = Regex("[+*#0-9][0-9 ()*#.,-]{1,31}")
/** A number the phone may call or text. Anything else, such as a sender's name, has no way back. */
fun number(raw: String) = raw.trim().takeIf { dialable.matches(it) }
fun smsState(type: Int) = when (type) {
    Telephony.Sms.MESSAGE_TYPE_INBOX -> "received"
    Telephony.Sms.MESSAGE_TYPE_SENT -> "sent"
    Telephony.Sms.MESSAGE_TYPE_FAILED -> "failed"
    else -> "sending"
}
fun callKind(type: Int) = when (type) {
    CallLog.Calls.OUTGOING_TYPE -> "out"
    CallLog.Calls.INCOMING_TYPE,CallLog.Calls.ANSWERED_EXTERNALLY_TYPE -> "in"
    else -> "missed"
}
private fun Cursor.text(key: String) = getString(getColumnIndexOrThrow(key))
private fun Cursor.number(key: String) = getLong(getColumnIndexOrThrow(key))

/** Names and faces for numbers. Without access to contacts there are only numbers. */
class People(private val app: Tandem,private val link: PhoneLink) {
    private val known = ConcurrentHashMap<String,Pair<String?,Obj?>>()
    fun find(number: String?): Pair<String?,Obj?> {
        if (number.isNullOrBlank() || !app.granted(android.Manifest.permission.READ_CONTACTS)) return null to null
        known[number]?.let { return it }
        val found = runCatching {
            app.contentResolver.query(Uri.withAppendedPath(ContactsContract.PhoneLookup.CONTENT_FILTER_URI,Uri.encode(number)),
                arrayOf("display_name","photo_thumb_uri"),null,null,null)?.use { c ->
                if (!c.moveToFirst()) return@use null
                val face = c.getString(1)?.let { uri ->
                    app.contentResolver.openInputStream(Uri.parse(uri))?.use(android.graphics.BitmapFactory::decodeStream)
                }
                clip(c.getString(0),200) to link.blob(face,128)
            }
        }.getOrNull() ?: (null to null)
        if (known.size>500) known.clear()
        known[number] = found
        return found
    }
    fun forget() = known.clear()
}

class Messages(private val app: Tandem,private val link: PhoneLink) {
    val people = People(app,link)
    private val columns = arrayOf("_id","thread_id","address","body","date","type","read")
    private val seen = mutableMapOf<Long,Int>()
    private var watching = false
    private var job: Job? = null
    private val observer = object: ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(self: Boolean) {
            job?.cancel()
            job = link.scope.launch(link.inOrder) { delay(300); news(true) }
        }
    }
    fun start() {
        if (watching) return
        watching = true
        people.forget()
        app.contentResolver.registerContentObserver(Telephony.Sms.CONTENT_URI,true,observer)
        link.scope.launch(link.inOrder) { news(false) }
    }
    fun stop() {
        if (watching) app.contentResolver.unregisterContentObserver(observer)
        watching = false
    }
    private fun query(where: String?,args: Array<String>?,use: (Cursor)->Unit) {
        app.contentResolver.query(Telephony.Sms.CONTENT_URI,columns,where,args,"date DESC")?.use(use)
    }
    private fun row(c: Cursor) = buildJsonObject {
        val type = c.number("type").toInt()
        put("id",c.number("_id").toString())
        put("from_me",type!=Telephony.Sms.MESSAGE_TYPE_INBOX)
        put("text",clip(c.text("body"),4000))
        put("at",c.number("date"))
        put("status",smsState(type))
    }
    /** Tells the laptop about the newest messages that are new or changed. */
    private fun news(tell: Boolean) {
        val rows = mutableListOf<Pair<String,Obj>>()
        runCatching {
            query("type != 3",null) { c ->
                var n = 0
                while (n++<20 && c.moveToNext()) {
                    val type = c.number("type").toInt()
                    if (seen.put(c.number("_id"),type)!=type) rows.add(c.number("thread_id").toString() to row(c))
                }
            }
        }
        if (tell) rows.asReversed().forEach { (thread,m) -> app.send(frame("message") { put("thread_id",thread); put("message",m) }) }
    }
    fun threads(before: Long?,limit: Int): JsonArray {
        val rows = linkedMapOf<Long,JsonObjectBuilder.()->Unit>()
        val unread = mutableMapOf<Long,Int>()
        query("type != 3"+if (before!=null) " AND date < ?" else "",before?.let { arrayOf(it.toString()) }) { c ->
            // Newest first, so the first message of a thread is the one to show. The scan is bounded for very long histories.
            var scanned = 0
            while (scanned++<6000 && c.moveToNext()) {
                val id = c.number("thread_id")
                if (id !in rows) {
                    if (rows.size>=limit) continue
                    val address = c.text("address")
                    val snippet = clip(c.text("body"),200)
                    val at = c.number("date")
                    rows[id] = {
                        val (name,photo) = people.find(address)
                        put("id",id.toString()); put("name",name ?: address); put("address",address)
                        put("photo",photo ?: JsonNull); put("snippet",snippet); put("at",at)
                    }
                }
                if (c.number("read")==0L && c.number("type").toInt()==Telephony.Sms.MESSAGE_TYPE_INBOX) unread.merge(id,1,Int::plus)
            }
        }
        return JsonArray(rows.map { (id,fill) -> buildJsonObject { fill(); put("unread",unread[id] ?: 0) } })
    }
    fun history(thread: String,before: Long?,limit: Int): JsonArray {
        val id = thread.toLongOrNull() ?: throw Refused("bad_request")
        val rows = mutableListOf<Obj>()
        query("type != 3 AND thread_id = ?"+if (before!=null) " AND date < ?" else "",listOfNotNull(id.toString(),before?.toString()).toTypedArray()) { c ->
            while (rows.size<limit && c.moveToNext()) rows.add(row(c))
        }
        return JsonArray(rows.asReversed())
    }
    /** Returns once the network took the message. Android files it under the sent messages itself. */
    suspend fun write(address: String,text: String) {
        val to = number(address) ?: throw Refused("bad_request")
        if (text.isBlank() || text.length>1600) throw Refused("too_large")
        val base = app.sys<SmsManager>()
        val sim = SubscriptionManager.getDefaultSmsSubscriptionId()
        val sms = if (sim!=SubscriptionManager.INVALID_SUBSCRIPTION_ID) base.createForSubscriptionId(sim) else base
        val parts = sms.divideMessage(text)
        val action = "dev.tandem.app.SENT."+UUID.randomUUID()
        val done = CompletableDeferred<Boolean>()
        var left = parts.size
        val receiver = object: BroadcastReceiver() {
            override fun onReceive(c: Context,i: Intent) {
                if (resultCode!=Activity.RESULT_OK) done.complete(false) else if (--left==0) done.complete(true)
            }
        }
        app.registerReceiver(receiver,IntentFilter(action),Context.RECEIVER_NOT_EXPORTED)
        try {
            val sent = ArrayList(parts.indices.map {
                PendingIntent.getBroadcast(app,it,Intent(action).setPackage(app.packageName),PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_ONE_SHOT)
            })
            sms.sendMultipartTextMessage(to,null,parts,sent,null)
            // No answer yet is not a failure: the thread shows the message as sending until it is through.
            if (withTimeoutOrNull(11000) { done.await() }==false) throw Refused("not_sent")
        } finally { app.unregisterReceiver(receiver) }
    }
}

class Calls(private val app: Tandem,private val link: PhoneLink) {
    private var watching = false
    private var last: Obj? = null
    private var since = 0L
    private var ringer: Int? = null
    private val telecom get() = app.sys<TelecomManager>()
    private val receiver = object: BroadcastReceiver() {
        override fun onReceive(c: Context,i: Intent) {
            val state = i.getStringExtra(TelephonyManager.EXTRA_STATE) ?: return
            @Suppress("DEPRECATION") val number = i.getStringExtra(TelephonyManager.EXTRA_INCOMING_NUMBER)
            changed(state,number)
        }
    }
    fun start() {
        if (watching) return
        watching = true
        app.registerReceiver(receiver,IntentFilter(TelephonyManager.ACTION_PHONE_STATE_CHANGED),Context.RECEIVER_NOT_EXPORTED)
    }
    fun stop() {
        if (watching) app.unregisterReceiver(receiver)
        watching = false
        restore()
    }
    fun repeat() { last?.takeIf { it["call"] !is JsonNull }?.let(app::send) }
    /** Android reports each change twice: first without the number, then with it. */
    private fun changed(state: String,number: String?) {
        if (state==TelephonyManager.EXTRA_STATE_IDLE) restore()
        val before = last.obj("call")
        val now = when (state) {
            TelephonyManager.EXTRA_STATE_RINGING -> "ringing"
            TelephonyManager.EXTRA_STATE_OFFHOOK -> "active"
            else -> null
        }
        if (before.str("state")!=now) since = System.currentTimeMillis()
        val known = number ?: before.str("number")
        val at = since
        link.scope.launch(link.inOrder) {
            val (name,photo) = link.messages.people.find(known)
            val message = frame("call") {
                put("call",if (now==null) JsonNull else buildJsonObject {
                    put("state",now); put("name",name); put("number",known); put("photo",photo ?: JsonNull); put("since",at)
                })
            }
            if (message!=last) {
                last = message
                app.send(message)
            }
        }
    }
    private fun restore() {
        ringer?.let { app.sys<AudioManager>().ringerMode = it }
        ringer = null
    }
    // A permission that was taken back throws, and PhoneLink answers that with "needs_permission".
    @android.annotation.SuppressLint("MissingPermission") @Suppress("DEPRECATION") fun act(what: String) {
        when (what) {
            "answer" -> telecom.acceptRingingCall()
            "decline","hang_up" -> if (!telecom.endCall()) throw Refused("not_found")
            "silence" -> {
                // Only the phone's own dialler may silence a call, so this vibrates until the call is over.
                val audio = app.sys<AudioManager>()
                if (ringer==null && audio.ringerMode==AudioManager.RINGER_MODE_NORMAL) {
                    ringer = audio.ringerMode
                    audio.ringerMode = AudioManager.RINGER_MODE_VIBRATE
                }
            }
            else -> throw Refused("bad_request")
        }
    }
    @android.annotation.SuppressLint("MissingPermission") fun dial(raw: String) {
        val to = number(raw)?.takeIf { '*' !in it && '#' !in it } ?: throw Refused("bad_request")
        // Someone calling for help should do it on the phone, where they can speak.
        if (app.sys<TelephonyManager>().isEmergencyNumber(to)) throw Refused("not_allowed")
        telecom.placeCall(Uri.fromParts("tel",to,null),null)
    }
    fun log(before: Long?,limit: Int): JsonArray {
        val rows = mutableListOf<Obj>()
        app.contentResolver.query(CallLog.Calls.CONTENT_URI,arrayOf("name","number","type","date","duration"),
            if (before!=null) "date < ?" else null,before?.let { arrayOf(it.toString()) },"date DESC")?.use { c ->
            while (rows.size<limit && c.moveToNext()) {
                val number = c.text("number")
                rows.add(buildJsonObject {
                    put("name",c.text("name")?.takeIf { it.isNotBlank() } ?: link.messages.people.find(number).first)
                    put("number",number?.takeIf { it.isNotBlank() })
                    put("kind",callKind(c.number("type").toInt()))
                    put("at",c.number("date"))
                    put("seconds",c.number("duration"))
                })
            }
        }
        return JsonArray(rows)
    }
}
