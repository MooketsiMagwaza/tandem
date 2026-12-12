package dev.tandem.app

import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.media.*
import android.net.*
import android.os.*
import android.service.notification.*
import android.service.quicksettings.TileService
import androidx.glance.appwidget.updateAll
import java.util.Calendar
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

val Context.app get() = applicationContext as Tandem
inline fun <reified T: Any> Context.sys() = requireNotNull(getSystemService(T::class.java))
fun Context.phone() = buildJsonObject {
    put("at",System.currentTimeMillis())
    put("name",Build.MODEL)
    put("model",Build.MODEL)
    put("android",Build.VERSION.RELEASE)
    val battery = registerReceiver(null,IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    put("battery",buildJsonObject {
        val level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL,-1)
        val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE,-1)
        put("level",if (level!=null && level>=0 && scale!=null && scale>0) level*100.0/scale else null)
        put("charging",battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED,-1)?.takeIf { it>=0 }?.let { it>0 })
        put("temp",battery?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE,Int.MIN_VALUE)?.takeUnless { it==Int.MIN_VALUE }?.div(10.0))
    })
    val mem = ActivityManager.MemoryInfo().also { sys<ActivityManager>().getMemoryInfo(it) }
    put("mem_total",mem.totalMem.takeIf { it>0 })
    put("mem_used",(mem.totalMem-mem.availMem).takeIf { mem.totalMem>0 })
    val disk = runCatching { StatFs(Environment.getDataDirectory().path) }.getOrNull()
    put("disk_total",disk?.totalBytes)
    put("disk_used",disk?.let { it.totalBytes-it.availableBytes })
    val cm = sys<ConnectivityManager>()
    val caps = cm.getNetworkCapabilities(cm.activeNetwork)
    put("network",when {
        cm.activeNetwork==null -> "none"
        caps==null -> null
        caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
        caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "mobile"
        else -> "other"
    })
    put("cpu",JsonNull)
}

class LinkService : Service() {
    override fun onBind(intent: Intent?) = null
    override fun onStartCommand(intent: Intent?,flags: Int,startId: Int): Int {
        if (app.host==null || !app.stay) {
            stopSelf()
            return START_NOT_STICKY
        }
        try {
            startForeground(1,app.signals.status(),ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE)
            app.service = true
            app.reconcile()
        } catch (_: RuntimeException) {
            app.say("Background connection unavailable")
            stopSelf()
        }
        return if (app.service) START_STICKY else START_NOT_STICKY
    }
    override fun onDestroy() {
        app.service = false
        stopForeground(STOP_FOREGROUND_REMOVE)
        super.onDestroy()
        if (!app.visible) app.reconcile()
    }
}

val alerts = listOf("Agent needs you","Agent finished","Battery low","Laptop hot","Memory low","Disk nearly full","Laptop unreachable")
fun duration(ms: Long?): String {
    if (ms==null) return "—"
    val minutes = ms.coerceAtLeast(0)/60000
    return if (minutes<60) "$minutes min" else "${minutes/60} h ${minutes%60} min"
}
fun Obj?.elapsed(now: Long): String {
    val start = long("started_at") ?: return "—"
    val end = if (str("state") in listOf("done","failed")) long("updated_at") ?: return "—" else now
    return duration(end-start)
}
class Signals(private val app: Tandem) {
    private val manager = app.sys<NotificationManager>()
    private val prefs = app.prefs
    private val episodes = Episodes(prefs.getStringSet("episodes",null).orEmpty().toMutableSet())
    private var offline = prefs.getLong("offline",0)
    private var ringtone: Ringtone? = null
    private val handler = Handler(Looper.getMainLooper())
    private val scope = CoroutineScope(SupervisorJob()+Dispatchers.Main)
    private var widgets: Job? = null
    private var lastDraw = -10000L
    private val open by lazy {
        PendingIntent.getActivity(app,1,Intent(app,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
    }
    fun channels() {
        manager.createNotificationChannels(listOf(
            NotificationChannel("link","Connection",NotificationManager.IMPORTANCE_LOW),
            NotificationChannel("alerts","Alerts",NotificationManager.IMPORTANCE_DEFAULT),
            NotificationChannel("agent","Pinned agent",NotificationManager.IMPORTANCE_DEFAULT)
        ))
    }
    private fun note(channel: String,title: String) = Notification.Builder(app,channel)
        .setContentTitle(title).setContentIntent(open).setSmallIcon(R.drawable.orb)
        .setVisibility(Notification.VISIBILITY_SECRET)
    fun status() = note("link","Tandem").setOngoing(true)
        .setContentText(if (app.feed.online) "Connected to laptop" else "Reconnecting to laptop").build()
    private fun alert(key: String, tag: String = key) {
        if (!prefs.getBoolean(key,true) || !manager.areNotificationsEnabled()) return
        if (prefs.getBoolean("quiet",false) && quiet(Calendar.getInstance().get(Calendar.HOUR_OF_DAY),
                prefs.getInt("from",22),prefs.getInt("to",7))) return
        manager.notify(tag,2,note("alerts",key).setAutoCancel(true).build())
    }
    fun agents(before: List<Obj>?, after: List<Obj>?) {
        if (after==null) return
        val prior = before.orEmpty().associateBy { it.str("id") }
        for (a in after) {
            val id = a.str("id") ?: continue
            val state = a.str("state")
            if (episodes.edge("ask:$id",state=="needs",state!=null && state!="needs")) alert(alerts[0],id)
            val finished = state=="done" || state=="failed"
            if (episodes.edge("end:$id",finished,state!=null && !finished) && prior[id]!=null) alert(alerts[1],id)
        }
        persist()
    }
    private fun persist() {
        if (prefs.getStringSet("episodes",null)!=episodes.active)
            prefs.edit().putStringSet("episodes",episodes.active.toSet()).apply()
    }
    fun check() {
        val now = System.currentTimeMillis()
        val since = when {
            app.feed.online -> 0L
            offline>0 -> offline
            else -> now
        }
        if (offline!=since) {
            offline = since
            prefs.edit().putLong("offline",since).apply()
        }
        episodes.check(if (since==0L) app.feed.stats else null,if (since==0L) 0 else now-since).forEach { alert(it) }
        persist()
    }
    fun pause() {
        offline = 0
        episodes.active.remove(alerts.last())
        persist()
        manager.cancel(3)
    }
    fun reset() {
        offline = 0
        episodes.active.clear()
        manager.cancelAll()
        refresh(true)
    }
    fun refresh(force: Boolean=false) {
        val feed = app.feed
        if (app.service && manager.areNotificationsEnabled()) manager.notify(1,status())
        val pin = prefs.getString("pin",null)
        val agent = pin?.let { id -> feed.agents?.firstOrNull { it.str("id")==id } }
        if (Build.VERSION.SDK_INT>=36 && Build.VERSION.SDK_INT_FULL>=Build.VERSION_CODES_FULL.BAKLAVA_1 && agent!=null && feed.online && app.active && manager.areNotificationsEnabled()) {
            val state = agent.str("state")
            val live = note("agent",agent.str("title") ?: "—").setOngoing(true)
                .setOnlyAlertOnce(true).setContentText(label(state))
                .setShortCriticalText(agent.elapsed(System.currentTimeMillis()))
                .setRequestPromotedOngoing(true)
            manager.notify(3,live.setVisibility(Notification.VISIBILITY_PRIVATE).build())
        } else manager.cancel(3)
        val now = SystemClock.elapsedRealtime()
        if (!force && now-lastDraw<5000 && feed.online) return
        lastDraw = now
        runCatching { TileService.requestListeningState(app,ComponentName(app,Quick::class.java)) }
        widgets?.cancel()
        widgets = scope.launch {
            listOf(BatterySquare(),AgentSquare(),AgentPill()).forEach { widget ->
                try { widget.updateAll(app) } catch (_: RuntimeException) { app.say("Cannot update widget") }
            }
        }
    }
    fun silence() {
        ringtone?.stop()
        ringtone = null
    }
    fun ring() {
        silence()
        ringtone = RingtoneManager.getRingtone(app,RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE))
        ringtone?.play()
        val current = ringtone
        handler.postDelayed({ if (current===ringtone) silence() },30000)
        if (current==null) app.say("Ringtone unavailable")
    }
}

class Mirror : NotificationListenerService() {
    private val shared = mutableMapOf<String,String>()

    private val preferencesChanged = SharedPreferences.OnSharedPreferenceChangeListener { _,key ->
        if (key==null || key=="mirror" || key.startsWith("app:")) {
            shared.toMap().forEach { (id,pkg) ->
                if (!eligible(pkg)) withdraw(id)
            }
        }
    }

    private fun eligible(pkg: String) = app.prefs.getBoolean("mirror",false) &&
        app.prefs.getBoolean("app:$pkg",false)

    override fun onListenerConnected() {
        super.onListenerConnected()
        app.prefs.registerOnSharedPreferenceChangeListener(preferencesChanged)
    }

    override fun onListenerDisconnected() {
        app.prefs.unregisterOnSharedPreferenceChangeListener(preferencesChanged)
        shared.keys.toList().forEach(::withdraw)
        super.onListenerDisconnected()
    }

    private fun withdraw(id: String) {
        if (shared.remove(id)!=null) app.send(frame("phone_notification_removed") { put("id",id) })
    }
    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val n = sbn.notification
        val pkg = sbn.packageName
        val ranking = Ranking()
        // Only notifications explicitly marked public are eligible, even while unlocked.
        if (!app.active || !eligible(pkg) ||
            pkg==packageName || sbn.isOngoing || n.visibility!=Notification.VISIBILITY_PUBLIC ||
            sys<KeyguardManager>().isDeviceLocked || !currentRanking.getRanking(sbn.key,ranking) ||
            ranking.channel?.lockscreenVisibility in listOf(Notification.VISIBILITY_SECRET,Notification.VISIBILITY_PRIVATE) ||
            ranking.isSuspended || ranking.matchesInterruptionFilter().not() ||
            n.category in listOf(Notification.CATEGORY_MESSAGE,Notification.CATEGORY_EMAIL,Notification.CATEGORY_CALL)) {
            onNotificationRemoved(sbn)
            return
        }
        val title = n.extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val text = n.extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        if (sequenceOf(title,text).any { it?.contains(Regex("\\b\\d{4,8}\\b"))==true }) {
            withdraw(sbn.key)
            return
        }
        val name = runCatching { packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg,0)).toString() }.getOrDefault(pkg)
        if (app.send(frame("phone_notification") {
            put("notification",buildJsonObject {
                put("id",sbn.key)
                put("app",name)
                put("title",title)
                put("text",text)
                put("at",sbn.postTime)
            })
        })) shared[sbn.key] = pkg
    }
    override fun onNotificationRemoved(sbn: StatusBarNotification) {
        withdraw(sbn.key)
    }
}
