package dev.tandem.app

import android.app.*
import android.content.*
import android.graphics.*
import android.graphics.drawable.*
import android.media.MediaMetadata
import android.media.session.*
import android.os.*
import android.service.notification.*
import kotlinx.coroutines.*
import kotlinx.serialization.json.*

/** Leaves out what has a place of its own on the laptop, or repeats something already shown. */
fun mirrored(own: Boolean,ongoing: Boolean,media: Boolean,summary: Boolean,children: Boolean,allowed: Boolean) =
    allowed && !own && !ongoing && !media && !(summary && children)

/** Names a button so that it cannot be mistaken for another after the notification changed. */
fun actionId(index: Int,label: String) = "$index:$label"

/** Reads this phone's notifications and what it plays, for the paired laptop. */
class Mirror : NotificationListenerService() {
    companion object {
        /** The running listener, or null while Android has not connected it. */
        @Volatile var live: Mirror? = null
            private set
    }
    /** The last version the laptop got, so that a repeated update costs nothing. */
    private val shown = mutableMapOf<String,Obj>()
    private val link get() = app.link
    private var player: MediaController? = null
    private var played: Obj? = null
    private val sessions get() = sys<MediaSessionManager>()
    private val me by lazy { ComponentName(this,Mirror::class.java) }
    private val playing = object: MediaController.Callback() {
        override fun onPlaybackStateChanged(state: PlaybackState?) = choose()
        override fun onMetadataChanged(metadata: MediaMetadata?) = tellMedia()
        override fun onSessionDestroyed() = choose()
    }
    private val sessionsChanged = MediaSessionManager.OnActiveSessionsChangedListener { choose() }

    override fun onListenerConnected() {
        live = this
        runCatching { sessions.addOnActiveSessionsChangedListener(sessionsChanged,me) }
        link.refresh()
        sendAll()
        choose()
    }
    override fun onListenerDisconnected() {
        live = null
        runCatching { sessions.removeOnActiveSessionsChangedListener(sessionsChanged) }
        player?.unregisterCallback(playing)
        player = null
        link.refresh()
    }
    override fun onDestroy() {
        live = null
        super.onDestroy()
    }
    private fun wanted(sbn: StatusBarNotification,all: List<StatusBarNotification>): Boolean {
        val n = sbn.notification
        return mirrored(sbn.packageName==packageName,sbn.isOngoing,n.extras.containsKey(Notification.EXTRA_MEDIA_SESSION),
            n.flags and Notification.FLAG_GROUP_SUMMARY!=0,
            all.any { it.key!=sbn.key && it.groupKey==sbn.groupKey && it.notification.flags and Notification.FLAG_GROUP_SUMMARY==0 },
            link.on("notifications") && app.prefs.getBoolean("app:${sbn.packageName}",true))
    }
    private fun current() = runCatching { activeNotifications?.toList() }.getOrNull().orEmpty()

    /** Everything on the phone right now, for a laptop that has just connected. */
    fun sendAll() {
        link.scope.launch(link.inOrder) {
            if (!app.feed.online) return@launch
            val all = current()
            val rows = all.filter { wanted(it,all) }.sortedByDescending { it.postTime }.take(200).map { it.key to describe(it) }
            shown.clear()
            // One message has room for about 250 KB. The rest follow one by one.
            var room = 180000
            val first = rows.takeWhile { (_,o) -> room -= o.toString().toByteArray().size; room>0 }
            if (app.send(frame("phone_notifications") { put("notifications",JsonArray(first.map { it.second })) })) shown.putAll(first)
            for ((key,o) in rows.drop(first.size)) if (app.send(frame("phone_notification") { put("notification",o) })) shown[key] = o
        }
        played = null
        tellMedia()
    }
    fun settingsChanged() {
        link.scope.launch(link.inOrder) {
            val all = current().associateBy { it.key }
            shown.keys.toList().filter { k -> all[k]?.let { wanted(it,all.values.toList()) }!=true }.forEach(::withdraw)
        }
    }
    private fun withdraw(key: String) {
        if (shown.remove(key)!=null) app.send(frame("phone_notification_removed") { put("id",key) })
    }
    override fun onNotificationPosted(sbn: StatusBarNotification) {
        link.scope.launch(link.inOrder) {
            if (!app.active || !app.feed.online) return@launch
            val all = current()
            if (!wanted(sbn,all)) return@launch withdraw(sbn.key)
            // A child makes its group's summary a repetition.
            all.filter { it.groupKey==sbn.groupKey && it.key!=sbn.key && !wanted(it,all) }.forEach { withdraw(it.key) }
            val row = describe(sbn)
            if (shown[sbn.key]!=row && app.send(frame("phone_notification") { put("notification",row) })) shown[sbn.key] = row
        }
    }
    override fun onNotificationRemoved(sbn: StatusBarNotification) {
        link.scope.launch(link.inOrder) { withdraw(sbn.key) }
    }

    private fun name(pkg: String) = runCatching {
        packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg,0)).toString()
    }.getOrDefault(pkg)
    private fun draw(d: Drawable?,size: Int): Bitmap? {
        if (d==null) return null
        if (d is BitmapDrawable) return d.bitmap
        return runCatching {
            Bitmap.createBitmap(size,size,Bitmap.Config.ARGB_8888).also { d.setBounds(0,0,size,size); d.draw(Canvas(it)) }
        }.getOrNull()
    }
    private inline fun <reified T: Parcelable> Bundle.piece(key: String): T? = if (Build.VERSION.SDK_INT>=33)
        getParcelable(key,T::class.java) else @Suppress("DEPRECATION") (getParcelable<Parcelable>(key) as? T)

    private fun describe(sbn: StatusBarNotification): Obj {
        val n = sbn.notification
        val x = n.extras
        val ranking = Ranking().takeIf { currentRanking.getRanking(sbn.key,it) }
        val lines = x.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)?.takeIf { it.isNotEmpty() }?.joinToString("\n")
        val picture = x.piece<Bitmap>(Notification.EXTRA_PICTURE)
            ?: if (Build.VERSION.SDK_INT>=31) x.piece<Icon>(Notification.EXTRA_PICTURE_ICON)?.let { draw(it.loadDrawable(this),1024) } else null
        @Suppress("DEPRECATION")
        val chat = Notification.MessagingStyle.Message.getMessagesFromBundleArray(x.getParcelableArray(Notification.EXTRA_MESSAGES)).takeLast(25)
        val steps = x.getInt(Notification.EXTRA_PROGRESS_MAX,0)
        val unsure = x.getBoolean(Notification.EXTRA_PROGRESS_INDETERMINATE,false)
        return buildJsonObject {
            put("id",sbn.key)
            put("package",sbn.packageName)
            put("app",clip(name(sbn.packageName),200))
            put("app_icon",link.blob(draw(runCatching { packageManager.getApplicationIcon(sbn.packageName) }.getOrNull(),96),96) ?: JsonNull)
            put("title",clip(x.getCharSequence(Notification.EXTRA_TITLE_BIG) ?: x.getCharSequence(Notification.EXTRA_TITLE),500))
            put("text",clip(lines ?: x.getCharSequence(Notification.EXTRA_BIG_TEXT) ?: x.getCharSequence(Notification.EXTRA_TEXT)))
            put("conversation",clip(x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE),500))
            put("messages",buildJsonArray {
                for (m in chat) add(buildJsonObject {
                    put("sender",clip(m.senderPerson?.name,200))
                    put("text",clip(m.text,2000))
                    put("at",m.timestamp)
                    put("image",m.dataUri?.takeIf { m.dataMimeType?.startsWith("image/")==true && it.scheme=="content" }?.let { uri ->
                        runCatching { contentResolver.openInputStream(uri)?.use(BitmapFactory::decodeStream) }.getOrNull()?.let { link.blob(it,1024,true) }
                    } ?: JsonNull)
                })
            })
            put("large_icon",link.blob(draw(runCatching { n.getLargeIcon()?.loadDrawable(this@Mirror) }.getOrNull(),192),192) ?: JsonNull)
            put("picture",link.blob(picture,1024,true) ?: JsonNull)
            put("at",if (n.`when`>0) n.`when` else sbn.postTime)
            put("category",n.category)
            // What stays quiet on the phone stays quiet on the laptop.
            put("silent",ranking!=null && (ranking.importance<NotificationManager.IMPORTANCE_DEFAULT || !ranking.matchesInterruptionFilter()))
            put("progress",if (steps>0 || unsure) buildJsonObject {
                put("value",x.getInt(Notification.EXTRA_PROGRESS,0)); put("max",steps); put("indeterminate",unsure)
            } else JsonNull)
            put("actions",buildJsonArray {
                n.actions.orEmpty().forEachIndexed { i,a ->
                    val label = a.title?.toString().orEmpty()
                    if (label.isNotBlank() && a.actionIntent!=null) add(buildJsonObject {
                        put("id",clip(actionId(i,label),200)); put("label",clip(label,200))
                        put("reply",a.remoteInputs?.any { it.allowFreeFormInput }==true)
                    })
                }
            })
            put("dismissable",sbn.isClearable)
        }
    }
    fun dismiss(key: String) {
        val all = current()
        val note = all.firstOrNull { it.key==key } ?: throw Refused("not_found")
        if (!note.isClearable || !wanted(note,all)) throw Refused("not_allowed")
        cancelNotification(key)
    }
    /** Presses one of a notification's own buttons, with an answer where it takes one. */
    fun act(key: String,id: String,reply: String?) {
        val all = current()
        val sbn = all.firstOrNull { it.key==key } ?: throw Refused("not_found")
        if (!wanted(sbn,all)) throw Refused("not_allowed")
        val action = sbn.notification.actions.orEmpty().filterIndexed { i,a -> clip(actionId(i,a.title?.toString().orEmpty()),200)==id }
            .firstOrNull() ?: throw Refused("not_found")
        // The app asked for the phone to be unlocked first. A laptop is no way around that.
        if (action.isAuthenticationRequired && sys<KeyguardManager>().isDeviceLocked) throw Refused("unlock_phone")
        val fill = Intent()
        if (reply!=null) {
            val inputs = action.remoteInputs?.filter { it.allowFreeFormInput }.orEmpty()
            if (inputs.isEmpty() || reply.isBlank()) throw Refused("bad_request")
            RemoteInput.addResultsToIntent(action.remoteInputs,fill,Bundle().apply { inputs.forEach { putCharSequence(it.resultKey,reply) } })
            RemoteInput.setResultsSource(fill,RemoteInput.SOURCE_FREE_FORM_INPUT)
        }
        try { action.actionIntent.send(this,0,fill) } catch (_: PendingIntent.CanceledException) { throw Refused("not_found") }
    }

    private fun choose() {
        val all = runCatching { sessions.getActiveSessions(me) }.getOrNull().orEmpty().filter { it.packageName!=packageName }
        val best = all.firstOrNull { it.playbackState?.state==PlaybackState.STATE_PLAYING } ?: all.firstOrNull()
        if (best?.sessionToken!=player?.sessionToken) {
            player?.unregisterCallback(playing)
            player = best
            player?.registerCallback(playing,Handler(Looper.getMainLooper()))
        }
        tellMedia()
    }
    private fun tellMedia() {
        val p = player
        val data = p?.metadata
        val state = p?.playbackState
        link.scope.launch {
            app.mine = if (data==null) null else Track(name(p.packageName),data.getText(MediaMetadata.METADATA_KEY_TITLE)?.toString(),
                data.getText(MediaMetadata.METADATA_KEY_ARTIST)?.toString(),state?.state==PlaybackState.STATE_PLAYING,
                data.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: data.getBitmap(MediaMetadata.METADATA_KEY_ART))
        }
        link.scope.launch(link.inOrder) {
            if (!app.feed.online || !link.on("media")) return@launch
            val art = data?.let { it.getBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART) ?: it.getBitmap(MediaMetadata.METADATA_KEY_ART) }
            val now = frame("media") {
                put("source","phone")
                put("media",if (p==null || data==null) JsonNull else buildJsonObject {
                    put("app",clip(name(p.packageName),200))
                    put("title",clip(data.getText(MediaMetadata.METADATA_KEY_TITLE),500))
                    put("artist",clip(data.getText(MediaMetadata.METADATA_KEY_ARTIST),500))
                    put("art",link.blob(art,512,true) ?: JsonNull)
                    put("playing",state?.state==PlaybackState.STATE_PLAYING)
                    put("position_ms",state?.position?.takeIf { it>=0 })
                    put("duration_ms",data.getLong(MediaMetadata.METADATA_KEY_DURATION).takeIf { it>0 })
                    // The position belongs to the moment the player reported it, not to now.
                    put("at",if (state!=null && state.lastPositionUpdateTime>0)
                        System.currentTimeMillis()-(SystemClock.elapsedRealtime()-state.lastPositionUpdateTime) else System.currentTimeMillis())
                })
            }
            val same = JsonObject(now.obj("media").orEmpty()-"at")
            if (same!=played && app.send(now)) played = same
        }
    }
    fun media(what: String,position: Long?) {
        val controls = player?.transportControls ?: throw Refused("not_found")
        when (what) {
            "play" -> controls.play()
            "pause" -> controls.pause()
            "next" -> controls.skipToNext()
            "previous" -> controls.skipToPrevious()
            "seek" -> controls.seekTo(position?.takeIf { it>=0 } ?: throw Refused("bad_request"))
            else -> throw Refused("bad_request")
        }
    }
}
