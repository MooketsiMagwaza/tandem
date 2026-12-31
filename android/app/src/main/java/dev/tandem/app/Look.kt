package dev.tandem.app

import android.os.Build
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.geometry.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.layout.*
import androidx.compose.ui.platform.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*
import kotlin.math.*

import android.app.*
import android.content.*
import android.provider.Settings
import android.widget.TimePicker
import androidx.compose.material3.AlertDialog

import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions

@Composable fun Look(event: (String)->Unit) {
    val app = appState.current
    val p = palette.current
    val look = app.look
    fun set(key: String,v: Int) {
        app.buzz(8)
        look.edit().putInt(key,v).apply()
        app.revision++
        if (!app.demo && key in listOf("theme","shape")) app.signals.refresh(true)
    }
    Heading("Look")
    Column(fill.pad()) {
        repeat(2) { row ->
            if (row>0) Space(10)
            Row(fill,horizontalArrangement=Arrangement.spacedBy(10.dp)) {
                repeat(3) { col ->
                    val i = row*3+col
                    val theme = colors[i]
                    val selected = p.theme==i
                    val radius by animateFloatAsState(if (selected) 48f else 28f,tween(p.ms(400),easing=CubicBezierEasing(0.3f,1.5f,0.4f,1f)))
                    val shape = RoundedCornerShape(radius.dp)
                    Box(Modifier.weight(1f).height(96.dp).arrive(1+i).clip(shape).background(theme.field).drawBehind {
                        val step = 9.dp.toPx()
                        val n = ceil(size.width/step).toInt()
                        val m = ceil(size.height/step).toInt()
                        for (x in 0..n) for (y in 0..m)
                            drawCircle(theme.detail.copy(alpha=0.25f),step*0.22f,Offset((x+0.5f)*step,(y+0.5f)*step))
                    }.then(if (selected) Modifier.border(3.dp,p.ink,shape) else Modifier)
                        .clickable { set("theme",i) }.padding(horizontal=15.dp,vertical=13.dp),
                        if (selected) Alignment.Center else Alignment.BottomStart) {
                        T(theme.title,14,theme.detail,600,lines=1)
                    }
                }
            }
        }
        val options = listOf("Background","Dot shape","Dot size","Motion")
        val labels = listOf(listOf("Night","Pure black","Day"),listOf("Round","Square","Diamond"),
            listOf("Chunky","Classic","Fine"),listOf("Still","Calm","Lively"))
        val sizes = listOf(40,54,72)
        val values = listOf(p.ground,p.shape,sizes.indexOf(p.cols),(look.getFloat("speed",1f)*2).toInt())
        options.forEachIndexed { i,name ->
            Section(name)
            FlowRow(fill.arrive(7+i),horizontalArrangement=Arrangement.spacedBy(8.dp),verticalArrangement=Arrangement.spacedBy(8.dp)) {
                labels[i].forEachIndexed { j,s ->
                    Chip(s,values[i]==j) {
                        if (i==3) {
                            app.buzz(8)
                            look.edit().putFloat("speed",j*0.5f).apply()
                            app.revision++
                        } else set(listOf("ground","shape","cols")[i],if (i==2) sizes[j] else j)
                    }
                }
            }
        }
        Option("Vibrate on touch","haptics")
        Section("Privacy")
        Option("Block screenshots","block",true)
        T("Applies to paired laptop data. Pairing codes are always protected.",14,p.dim)
        if (app.demo) {
            Section("Make something happen")
            val plugged = app.feed.stats.obj("battery").str("state")=="charging"
            val heavy = app.feed.procs?.any { it.str("name")=="cargo build" && (it.num("cpu") ?: 0.0)>0 }==true
            Column(verticalArrangement=Arrangement.spacedBy(8.dp)) {
                Chip(if (plugged) "Unplug the charger" else "Plug the charger in") { event("plug") }
                Chip(if (heavy) "Stop the big build" else "Start a big build") { event("load") }
                Chip("An agent asks for approval") { event("ask") }
                Chip("Exit demo") { app.forget() }
            }
        } else {
            Section("Device network")
            Option("Share this phone’s name","network") { app.network.open(it) }
            T("Exchange messages and links with phones and PCs on the same host. Open Messages → Devices.",14,p.dim)
            Connection()
        }
    }
}
@Composable private fun Option(name: String,key: String,initial: Boolean=false,after: (Boolean)->Unit={}) {
    val app = appState.current
    val p = palette.current
    app.revision
    val local = key=="block" || key=="haptics"
    val value = (if (local) app.look else app.prefs).getBoolean(key,initial)
    Row(fill.heightIn(min=48.dp).clickable {
        if (local) {
            app.look.edit().putBoolean(key,!value).apply()
            app.revision++
        } else app.toggle(key,!value)
        after(!value)
    },verticalAlignment=Alignment.CenterVertically) {
        T(name,15,p.ink,500,Modifier.weight(1f))
        Box(Modifier.width(48.dp).height(28.dp).panel(if (value) p.field else p.chip,14).padding(4.dp)) {
            Box(Modifier.align(if (value) Alignment.CenterEnd else Alignment.CenterStart).size(20.dp)
                .panel(if (value) p.fink else p.ink,10))
        }
    }
}
@Composable private fun Connection() {
    val app = appState.current
    val activity = requireNotNull(androidx.activity.compose.LocalActivity.current as? MainActivity)
    val p = palette.current
    app.revision
    val prefs = app.prefs
    val nm = app.sys<NotificationManager>()
    val access = nm.isNotificationListenerAccessGranted(ComponentName(app,Mirror::class.java))
    var picker by remember { mutableStateOf(false) }
    var confirm by remember { mutableStateOf(false) }
    fun settings(action: String) {
        runCatching { activity.startActivity(Intent(action).putExtra(Settings.EXTRA_APP_PACKAGE,app.packageName)) }
            .onFailure { app.say("Open notification settings") }
    }
    Section("Connection")
    T(app.feed.laptop.str("name") ?: prefs.getString("name",null) ?: "—",22,w=600)
    T(when {
        app.feed.online -> "Connected"
        app.feed.seen!=null -> "Last seen "+duration(clock.current-app.feed.seen!!)+" ago"
        else -> "Offline"
    },15,p.dim)
    val vpn = app.connectionStatus()
    T(vpn.label,15,p.dim)
    if (!app.feed.online && !app.feed.removed && !app.feed.refused) T(vpn.hint,14,p.dim)
    if (vpn!=VpnStatus.LOCAL) Chip("Open VPN") { app.openVpn() }
    val mine = remember { activity.version() }
    val theirs = app.feed.laptop.str("version")
    T("Phone $mine"+if (app.feed.online) ", laptop ${theirs ?: "unknown"}" else "",15,p.dim)
    if (app.feed.online && !app.demo) mismatch(mine,theirs)?.let { T(it,14,p.acc) }
    Option("Stay connected","stay",true) {
        if (it) activity.requestAlerts()
        app.reconcile()
    }
    T(if (app.stay) "Keep sharing in the background with an ongoing notification." else "Connected only while Tandem is open.",14,p.dim)
    if (app.stay && !app.service) T("Background connection inactive",14,p.acc)
    Section("What this phone shares")
    T("Battery, temperature, memory, storage, network type, model and Android version. Turn on what else your laptop may see.",15,p.dim)
    Space(6)
    for (f in features) {
        Option(f.title,"share:${f.key}",true) { app.link.refresh() }
        when (app.shares(f)) {
            "needs_permission" -> { T(f.why,14,p.dim); Space(8); Chip("Allow") { activity.allow(f) }; Space(8) }
            "unsupported" -> T("Not on this phone",14,p.dim)
        }
    }
    if (access && prefs.getBoolean("share:notifications",true)) {
        Option("Allow dismissal from Connect","dismiss") { app.link.refresh() }
        T("Closing a laptop popup always leaves the original on this phone. Enable this to clear notifications from the Connect panel.",14,p.dim)
    }
    if (access) { Space(8); Chip("Choose which apps") { picker = true } }
    else Restricted(activity)
    Section("Alerts")
    if (!nm.areNotificationsEnabled()) Chip("Allow notifications",true) {
        activity.requestAlerts()
        settings(Settings.ACTION_APP_NOTIFICATION_SETTINGS)
    }
    Option("Agent and laptop alerts","alerts_enabled",true)
    T("Connection status stays visible while connected in the background.",14,p.dim)
    if (prefs.getBoolean("alerts_enabled",true)) {
        Option("Alert sound and vibration","audible")
        T("Silent by default. If enabled, Android controls sound and vibration. Alerts stay silent while Tandem is open.",14,p.dim)
        alerts.forEach { Option(it,it,defaultAlert(it)) }
    }
    Chip("Android notification settings") { settings(Settings.ACTION_APP_NOTIFICATION_SETTINGS) }
    Option("Quiet hours","quiet")
    if (prefs.getBoolean("quiet",false)) {
        Row(fill,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            for (key in listOf("from","to")) {
                val hour = prefs.getInt(key,if (key=="from") 22 else 7)
                Chip((if (key=="from") "From " else "Until ")+hour.toString().padStart(2,'0')+":00") {
                    TimePickerDialog(activity,{ _: TimePicker,h: Int,_: Int ->
                        prefs.edit().putInt(key,h).apply()
                        app.revision++
                    },hour,0,true).show()
                }
            }
        }
    }
    if (Build.VERSION.SDK_INT>=36) {
        Section("Now Bar")
        Option("Show agents in the Now Bar","nowbar",false) { app.signals.refresh(true) }
        T("Whoever needs you comes first, then the newest one at work. Pin an agent in its details to keep it there.",14,p.dim)
        if (!nm.canPostPromotedNotifications()) {
            Space(8)
            Chip("Allow live notifications") { settings(Settings.ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS) }
        }
    }
    Space(20)
    Chip("Unpair device") { confirm=true }
    if (confirm) UnpairDialog { confirm=false }
    if (picker) {
        val packages = remember {
            val pm = app.packageManager
            pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER),0)
                .filter { it.activityInfo.packageName!=app.packageName }
                .map { it.activityInfo.packageName to it.loadLabel(pm).toString() }.distinctBy { it.first }.sortedBy { it.second }
        }
        AlertDialog(onDismissRequest={ picker=false },containerColor=p.card,title={ T("Choose apps",20,w=600) },
            text={ Column(fill.verticalScroll(rememberScrollState())) {
                if (packages.isEmpty()) T("No available apps")
                for ((pkg,name) in packages) Option(name,"app:$pkg",true) { app.link.refresh() }
            } },confirmButton={ Chip("Done",true) { picker=false } })
    }
}

/** Android blocks these permissions for apps that did not come from a store, until the owner says otherwise. */
@Composable internal fun Restricted(activity: MainActivity) {
    val p = palette.current
    if (Build.VERSION.SDK_INT<33) return
    Space(10)
    T("If Android says the setting is restricted: open App info, tap the three dots at the top, then Allow restricted settings.",14,p.dim)
    Space(8)
    Chip("App info") { activity.appInfo() }
}
/** After pairing: one thing at a time, each with the reason for it. */
@Composable internal fun SetupScreen() {
    val app = appState.current
    val p = palette.current
    val activity = requireNotNull(androidx.activity.compose.LocalActivity.current as? MainActivity)
    app.revision
    val steps = remember { features.filter { it.needs.isNotEmpty() || it.key=="notifications" } }
    var step by remember { mutableIntStateOf(0) }
    while (step<steps.size && app.shares(steps[step]) in listOf("on","unsupported")) step++
    if (step>=steps.size) return LaunchedEffect(Unit) { app.toggle("setup",true); app.link.refresh() }
    val f = steps[step]
    Column(Modifier.fillMaxSize().padding(horizontal=20.dp,vertical=28.dp)) {
        T("${step+1} of ${steps.size}",14,p.dim)
        Spacer(Modifier.weight(1f))
        Column(fill.panel(p.field,40).padding(24.dp)) {
            Orb(84,"working",p.fink)
            Space(20)
            T(f.title,34,p.fink,600,ls=-0.035f)
            Space(6)
            T(f.why,17,p.fink)
        }
        if (f.listener) Restricted(activity)
        Spacer(Modifier.weight(1f))
        Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            Chip("Allow",true) { activity.allow(f) }
            Chip("Not now") { step++ }
        }
        Space(10)
        T("You can change all of this in Look.",14,p.dim)
    }
}

@Composable internal fun UnpairDialog(cancel: ()->Unit) {
    val app=appState.current
    androidx.compose.material3.AlertDialog(onDismissRequest=cancel,containerColor=palette.current.card,
        title={ T("Unpair this device?",20,w=600) },
        text={ T("This removes the saved pairing here and cancels transfers. Remove the device on the host to revoke its access.") },
        confirmButton={ Chip("Unpair",true) { cancel(); app.forget() } },
        dismissButton={ Chip("Cancel") { cancel() } })
}
