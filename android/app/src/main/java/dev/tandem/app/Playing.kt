package dev.tandem.app

import android.app.*
import android.content.*
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.MediaMetadata
import android.media.session.*
import android.os.SystemClock
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.*
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*

data class Track(val app: String,val title: String?,val artist: String?,val playing: Boolean,val art: Bitmap?)
/** Which of the two to show: the one that plays, and this phone's when both or neither do. */
fun audible(phone: Boolean?,laptop: Boolean?) = when {
    phone==null && laptop==null -> null
    phone==null -> "laptop"
    laptop==null -> "phone"
    laptop && !phone -> "laptop"
    else -> "phone"
}

/**
 * What the laptop plays, as a player of this phone's own. That puts it on the lock screen, in the media
 * controls and in the Now Bar, with buttons that work the laptop.
 */
class Remote(private val app: Tandem) {
    private var session: MediaSession? = null
    private var job: Job? = null
    private var shown: String? = null
    fun update(media: Obj?) {
        val hash = media.obj("art").str("hash")
        if (hash==null) return show(media,null)
        app.cover?.takeIf { it.first==hash }?.let { return show(media,it.second) }
        job?.cancel()
        job = app.link.scope.launch {
            val art = withContext(Dispatchers.IO) {
                runCatching {
                    app.link.client.newCall(app.link.request("/v1/blob/$hash").build()).execute().use { r ->
                        r.body!!.bytes().takeIf { r.isSuccessful && it.size<20 shl 20 }?.let { BitmapFactory.decodeByteArray(it,0,it.size) }
                    }
                }.getOrNull()
            }
            if (art!=null) app.cover = hash to art
            show(app.feed.playing,art)
        }
    }
    fun show(media: Obj?,art: Bitmap?) {
        val manager = app.sys<NotificationManager>()
        // With nothing playing there is nothing to control, and this phone's own music comes first.
        if (media==null || media.flag("playing")!=true && session==null || app.mine?.playing==true || !app.prefs.getBoolean("nowbar",true)) {
            session?.release()
            session = null
            shown = null
            manager.cancel(5)
            return
        }
        val playing = media.flag("playing")==true
        val s = session ?: MediaSession(app,"laptop").also {
            session = it
            it.setCallback(object: MediaSession.Callback() {
                override fun onPlay() = press("play")
                override fun onPause() = press("pause")
                override fun onSkipToNext() = press("next")
                override fun onSkipToPrevious() = press("previous")
                override fun onSeekTo(pos: Long) = app.link.tell("media") { put("do",js("seek")); put("position_ms",js(pos)) }
            })
            it.isActive = true
        }
        val length = media.long("duration_ms") ?: -1
        s.setPlaybackState(PlaybackState.Builder().setState(if (playing) PlaybackState.STATE_PLAYING else PlaybackState.STATE_PAUSED,
            media.long("position_ms") ?: PlaybackState.PLAYBACK_POSITION_UNKNOWN,if (playing) 1f else 0f,SystemClock.elapsedRealtime())
            .setActions(PlaybackState.ACTION_PLAY or PlaybackState.ACTION_PAUSE or PlaybackState.ACTION_PLAY_PAUSE or
                PlaybackState.ACTION_SKIP_TO_NEXT or PlaybackState.ACTION_SKIP_TO_PREVIOUS or (if (length>0) PlaybackState.ACTION_SEEK_TO else 0)).build())
        val now = "${media.str("title")}|${media.str("artist")}|$playing|${art!=null}"
        if (now==shown) return
        shown = now
        s.setMetadata(MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE,media.str("title"))
            .putString(MediaMetadata.METADATA_KEY_ARTIST,media.str("artist")).putLong(MediaMetadata.METADATA_KEY_DURATION,length)
            .putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART,art).build())
        if (manager.areNotificationsEnabled()) manager.notify(5,Notification.Builder(app,"playing").setSmallIcon(R.drawable.orb)
            .setOnlyAlertOnce(true).setContentTitle(media.str("title")).setContentText(media.str("artist")).setSubText("On your laptop").setLargeIcon(art).setOngoing(playing)
            .setContentIntent(PendingIntent.getActivity(app,1,Intent(app,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE))
            .setStyle(Notification.MediaStyle().setMediaSession(s.sessionToken)).build())
    }
    fun press(what: String) = app.link.tell("media") { put("do",js(what)) }
    private fun js(v: String) = kotlinx.serialization.json.JsonPrimitive(v)
    private fun js(v: Long) = kotlinx.serialization.json.JsonPrimitive(v)
}

@Composable internal fun PlayingTile(t: Tile,feed: Feed) {
    val app = appState.current
    val p = palette.current
    val far = feed.playing
    val near = app.mine
    val both = near!=null && far!=null
    var other by remember { mutableStateOf(false) }
    val first = audible(near?.playing,if (far==null) null else far.flag("playing")==true)
    val side = if (both && other) (if (first=="phone") "laptop" else "phone") else first
    val phone = side=="phone"
    val title = if (phone) near?.title else far.str("title")
    val on = if (phone) near?.playing==true else far.flag("playing")==true
    val art = if (phone) near?.art else app.cover?.takeIf { it.first==far.obj("art").str("hash") }?.second
    val picture = remember(art) { art?.asImageBitmap() }
    fun press(what: String) {
        app.buzz(10)
        if (phone) runCatching { Mirror.live?.media(what,null) } else app.remote.press(what)
    }
    Box(Modifier.fillMaxSize().panel(p.card,if (t.h==1) 26 else 30)) {
        if (picture!=null && t.h>1) {
            Image(picture,null,Modifier.fillMaxSize(),contentScale=ContentScale.Crop)
            // Beside the words of a wide one there is room to see the cover itself.
            Box(Modifier.fillMaxSize().background(if (t.w>2 && !both) Brush.horizontalGradient(0f to p.bg.copy(alpha=0.92f),0.42f to p.bg.copy(alpha=0.78f),0.8f to Color.Transparent)
                else SolidColor(p.bg.copy(alpha=0.72f))))
        }
        if (side==null) return@Box Column(Modifier.padding(if (t.w==1) 10.dp else 18.dp)) {
            T("Playing",if (t.w==1) 12 else 14,p.dim,500,lines=1)
            if (t.w>1 && t.h>1) T(when {
                !feed.online -> "Nothing on this phone. Not connected to your laptop."
                !feed.heard && !app.demo -> "Asking your laptop what it plays"
                !app.listens() && !app.demo -> "Nothing on your laptop. Allow Now playing in Look to see this phone too."
                else -> "Nothing is playing on your phone or laptop"
            },16,p.ink,m=Modifier.padding(top=6.dp))
        }
        val where = ((if (phone) near?.app else far.str("app"))?.replaceFirstChar { it.uppercase() }?.let { "$it, " }.orEmpty())+(if (phone) "this phone" else "laptop")
        @Composable fun button(icon: String,name: String,big: Boolean=false) = Box(Modifier.size(if (big) 48.dp else 44.dp)
            .panel(if (big) p.field else p.chip,24).clickable(onClickLabel=name) { press(icon) },Alignment.Center) {
            val ink = if (big) p.fink else p.ink
            Canvas(Modifier.size(16.dp)) { control(icon,ink) }
        }
        if (t.w==1) Column(Modifier.fillMaxSize(),Arrangement.Center,Alignment.CenterHorizontally) { button(if (on) "pause" else "play",if (on) "Pause" else "Play",true) }
        else if (t.h==1) Row(Modifier.fillMaxSize().padding(start=16.dp,end=10.dp),Arrangement.spacedBy(8.dp),Alignment.CenterVertically) {
            Column(Modifier.weight(1f)) { T(title ?: "—",15,p.ink,600,lines=1); if (t.w>2) T(where,12,p.dim,lines=1) }
            button(if (on) "pause" else "play",if (on) "Pause" else "Play",true)
        } else Column(Modifier.fillMaxSize().padding(horizontal=18.dp,vertical=14.dp),Arrangement.SpaceBetween) {
            Row(fill.clickable(enabled=both,onClickLabel="Show the other device") { other = !other },verticalAlignment=Alignment.CenterVertically) {
                T(where,13,p.dim,500,Modifier.weight(1f),1)
                if (both) Row(horizontalArrangement=Arrangement.spacedBy(4.dp)) { for (i in 0..1) Box(Modifier.size(6.dp).panel(if ((i==1)==other) p.ink else p.chip,3)) }
            }
            Column(if (picture!=null && t.w>2) Modifier.fillMaxWidth(0.55f) else Modifier) {
                T(title ?: "—",if (t.w>2) 20 else 16,p.ink,600,lines=if (t.h>2) 2 else 1,ls=-0.02f)
                (if (phone) near?.artist else far.str("artist"))?.let { T(it,14,p.dim,lines=1) }
            }
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp),verticalAlignment=Alignment.CenterVertically) {
                if (t.w>2) button("previous","Previous")
                button(if (on) "pause" else "play",if (on) "Pause" else "Play",true)
                button("next","Next")
            }
        }
    }
}
private fun androidx.compose.ui.graphics.drawscope.DrawScope.control(what: String,ink: Color) {
    val w = size.width
    fun triangle(x: Float,flip: Boolean,width: Float) = drawPath(Path().apply {
        moveTo(if (flip) x+width else x,0f)
        lineTo(if (flip) x else x+width,w/2)
        lineTo(if (flip) x+width else x,w)
        close()
    },ink)
    fun bar(x: Float,width: Float) = drawRoundRect(ink,androidx.compose.ui.geometry.Offset(x,0f),androidx.compose.ui.geometry.Size(width,w),
        androidx.compose.ui.geometry.CornerRadius(width/3))
    when (what) {
        "play" -> triangle(w*0.14f,false,w*0.82f)
        "pause" -> { bar(w*0.14f,w*0.26f); bar(w*0.6f,w*0.26f) }
        "next" -> { triangle(0f,false,w*0.7f); bar(w*0.76f,w*0.18f) }
        else -> { bar(w*0.06f,w*0.18f); triangle(w*0.3f,true,w*0.7f) }
    }
}
