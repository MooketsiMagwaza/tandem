package dev.tandem.app

import android.app.*
import android.content.*
import android.content.pm.ServiceInfo
import android.media.*
import android.net.*
import android.os.*
import android.service.quicksettings.TileService
import androidx.glance.appwidget.updateAll
import androidx.core.app.NotificationCompat
import java.util.Calendar
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

val Context.app get() = applicationContext as Tandem
inline fun <reified T: Any> Context.sys() = requireNotNull(getSystemService(T::class.java))
fun Context.version(): String = packageManager.getPackageInfo(packageName,0).versionName.orEmpty()
fun Context.phone() = buildJsonObject {
    put("at",System.currentTimeMillis())
    put("name",Build.MODEL)
    put("model",Build.MODEL)
    put("android",Build.VERSION.RELEASE)
    put("version",version())
    val battery = registerReceiver(null,IntentFilter(Intent.ACTION_BATTERY_CHANGED))
    put("battery",buildJsonObject {
        val level = battery?.getIntExtra(BatteryManager.EXTRA_LEVEL,-1)
        val scale = battery?.getIntExtra(BatteryManager.EXTRA_SCALE,-1)
        put("level",if (level!=null && level>=0 && scale!=null && scale>0) level*100.0/scale else null)
        put("charging",battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED,-1)?.takeIf { it>=0 }?.let { it>0 })
        put("temp",battery?.getIntExtra(BatteryManager.EXTRA_TEMPERATURE,Int.MIN_VALUE)?.takeUnless { it==Int.MIN_VALUE }?.div(10.0))
        // Android learns both from how the phone is used. Right after a change it may not know yet.
        val plugged = (battery?.getIntExtra(BatteryManager.EXTRA_PLUGGED,0) ?: 0)>0
        put("minutes",if (plugged) sys<BatteryManager>().computeChargeTimeRemaining().takeIf { it>0 }?.div(60000)
            else sys<PowerManager>().batteryDischargePrediction?.toMinutes()?.takeIf { it>0 })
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
    return when {
        minutes<60 -> "$minutes min"
        minutes<2880 -> "${minutes/60} h ${minutes%60} min"
        else -> "${minutes/1440} days ${minutes%1440/60} h"
    }
}
fun Obj?.elapsed(now: Long): String {
    val start = long("started_at") ?: return "—"
    val end = if (str("state") in listOf("done","failed")) long("updated_at") ?: return "—" else now
    return duration(end-start)
}
internal fun defaultAlert(key: String) = key!=alerts[1] && key!=alerts.last()

/** Keep the events in the shade even if many arrive at once, but don't buzz for each one. */
internal class AlertSounds {
    private var last: Long? = null
    fun allow(enabled: Boolean, visible: Boolean, now: Long): Boolean {
        if (!enabled || visible || last?.let { now-it<60000 }==true) return false
        last = now
        return true
    }
}

class Signals(private val app: Tandem) {
    private val sounds = AlertSounds()
    private var statusOnline: Boolean? = null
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
    private fun opens(agent: Obj): PendingIntent {
        val id = agent.str("id").orEmpty()
        return PendingIntent.getActivity(app,id.hashCode(),Intent(app,MainActivity::class.java).setAction(AGENT).putExtra("agent",id),
            PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    /** Swiped away in the Now Bar. It stays away until another agent takes over or this one needs something new. */
    var dismissed = ""
    fun channels() {
        manager.createNotificationChannels(listOf(
            NotificationChannel("link","Connection",NotificationManager.IMPORTANCE_LOW),
            NotificationChannel("alerts","Alerts",NotificationManager.IMPORTANCE_DEFAULT),
            NotificationChannel("files","Files",NotificationManager.IMPORTANCE_LOW),
            NotificationChannel("playing","Playing on laptop",NotificationManager.IMPORTANCE_LOW),
            NotificationChannel("agent","Now Bar and Live Updates",NotificationManager.IMPORTANCE_DEFAULT).apply {
                setSound(null,null)
                enableVibration(false)
            }
        ))
    }
    private fun note(channel: String,title: String) = Notification.Builder(app,channel)
        .setContentTitle(title).setContentIntent(open).setSmallIcon(R.drawable.orb)
        .setVisibility(Notification.VISIBILITY_SECRET)
    fun status() = NotificationCompat.Builder(app,"link").setContentTitle("Tandem")
        .setContentIntent(open).setSmallIcon(R.drawable.orb).setVisibility(NotificationCompat.VISIBILITY_SECRET)
        .setSilent(true).setOnlyAlertOnce(true).setOngoing(true)
        .setContentText(if (app.feed.online) "Connected to laptop" else "Reconnecting to laptop").build()
    private fun alert(key: String, tag: String = key,agent: Obj? = null) {
        if (!prefs.getBoolean("alerts_enabled",true) || !prefs.getBoolean(key,defaultAlert(key)) || !manager.areNotificationsEnabled()) return
        if (prefs.getBoolean("quiet",false) && quiet(Calendar.getInstance().get(Calendar.HOUR_OF_DAY),
                prefs.getInt("from",22),prefs.getInt("to",7))) return
        val audible = sounds.allow(prefs.getBoolean("audible",false), app.visible, SystemClock.elapsedRealtime())
        val note = NotificationCompat.Builder(app,"alerts").setContentTitle(key).setContentIntent(open)
            .setSmallIcon(R.drawable.orb).setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setAutoCancel(true).setOnlyAlertOnce(true).setSilent(!audible)
        if (agent!=null) {
            // The lock screen says only that something happened, not to whom.
            note.setContentTitle(agent.str("title") ?: key).setContentText(if (key==alerts[0]) agent.str("activity") ?: key else key)
                .setContentIntent(opens(agent)).setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(note("alerts",key).build())
        }
        manager.notify(tag,2,note.build())
    }
    fun agents(before: List<Obj>?, after: List<Obj>?) {
        if (after==null) return
        val prior = before.orEmpty().associateBy { it.str("id") }
        for (a in after) {
            val id = a.str("id") ?: continue
            val state = a.str("state")
            if (episodes.edge("ask:$id",state=="needs",state!=null && state!="needs")) alert(alerts[0],id,a)
            // Cancel a resolved request only once. A completion uses the same
            // tag and must survive subsequent snapshots of the finished agent.
            if (prior[id]?.str("state")=="needs" && state!=null && state!="needs") manager.cancel(id,2)
            val finished = state=="done" || state=="failed"
            if (episodes.edge("end:$id",finished,state!=null && !finished) && prior[id]!=null) alert(alerts[1],id,a)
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
        if (app.service && manager.areNotificationsEnabled() && statusOnline!=feed.online) {
            manager.notify(1,status())
            statusOnline=feed.online
        }
        val agent = featured(feed.agents.orEmpty(),prefs.getString("pin",null))
        val state = agent.str("state")
        val key = agent.str("id")+state
        if (Build.VERSION.SDK_INT>=36 && Build.VERSION.SDK_INT_FULL>=Build.VERSION_CODES_FULL.BAKLAVA_1 && agent!=null && feed.online &&
            app.active && prefs.getBoolean("nowbar",false) && key!=dismissed && manager.areNotificationsEnabled()) {
            val working = feed.agents.orEmpty().count { it.str("state")=="work" }
            val started = agent.long("started_at")
            val live = note("agent",agent.str("title") ?: "Agent").setOngoing(true).setOnlyAlertOnce(true).setContentIntent(opens(agent))
                .setContentText(if (state=="needs") "Needs you" else agent.str("activity") ?: label(state))
                .setSubText(if (working>1) "$working working" else null)
                .setShortCriticalText(if (state=="needs") "Reply" else brief(started?.let { System.currentTimeMillis()-it }))
                .setStyle(Notification.ProgressStyle().setProgressIndeterminate(state=="work"))
                .setDeleteIntent(PendingIntent.getBroadcast(app,6,Intent(app,Dismissed::class.java).putExtra("key",key),
                    PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
                .setRequestPromotedOngoing(true).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(note("agent",if (state=="needs") "An agent needs you" else "An agent is working").build())
            if (started!=null) live.setWhen(started).setShowWhen(true).setUsesChronometer(state=="work")
            manager.notify(3,live.build())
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
class Dismissed : BroadcastReceiver() {
    override fun onReceive(c: Context,i: Intent) { c.app.signals.dismissed = i.getStringExtra("key").orEmpty() }
}
