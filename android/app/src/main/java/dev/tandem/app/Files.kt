package dev.tandem.app

import android.app.*
import android.content.*
import android.graphics.*
import android.net.Uri
import android.os.*
import android.provider.*
import android.util.Size
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.compose.runtime.mutableStateListOf
import java.io.*
import java.nio.ByteBuffer
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.*
import kotlinx.coroutines.sync.*
import kotlinx.serialization.json.*
import okhttp3.*
import okhttp3.MediaType.Companion.toMediaType
import okio.BufferedSink

private val step = 1L shl 20
/** The phone itself could not write a file, so asking the laptop again is of no use. */
private class Unsaved(cause: IOException): IOException(cause)
/** What the laptop hears once a file it sent is saved, or is not. */
fun receipt(id: String,name: String,size: Long,ok: Boolean,full: Boolean) = frame("transfer") {
    put("id",id); put("name",name); put("size",size); put("sent",if (ok) size else 0L)
    put("direction","outgoing"); put("state",if (ok) "done" else "failed")
    if (!ok) put("code",if (full) "storage" else "lost")
}
/** The pieces a file is sent in, so that a lost connection costs one of them and not the whole file. */
fun chunk(start: Long,size: Long) = "bytes $start-${minOf(size,start+step)-1}/$size"
/** The last part of a path, without anything a file system could trip over. */
fun fileName(raw: String) = raw.substringAfterLast('/').substringAfterLast('\\').filter { it>=' ' && it !in "<>:\"|?*" }
    .trim().trimStart('.').let { if (it.length<=120) it else {
        // The ending says what opens the file.
        val ending = it.substringAfterLast('.',"").takeIf { e -> e.length in 1..11 && ' ' !in e }?.let { e -> ".$e" }.orEmpty()
        it.take(120-ending.length).trimEnd(' ','.')+ending
    } }.ifBlank { "file" }

class Photos(private val app: Tandem,private val link: PhoneLink) {
    private val store = MediaStore.Images.Media.EXTERNAL_CONTENT_URI
    suspend fun recent(before: Long?,limit: Int): JsonArray = coroutineScope {
        data class Row(val id: Long,val at: Long,val w: Int,val h: Int)
        val rows = mutableListOf<Row>()
        app.contentResolver.query(store,arrayOf("_id","date_added","width","height"),
            if (before!=null) "date_added < ?" else null,before?.let { arrayOf((it/1000).toString()) },"date_added DESC")?.use { c ->
            while (rows.size<limit && c.moveToNext()) rows.add(Row(c.getLong(0),c.getLong(1)*1000,c.getInt(2),c.getInt(3)))
        }
        val gate = Semaphore(6)
        val end = SystemClock.elapsedRealtime()+11000
        JsonArray(rows.map { r -> async {
            gate.withPermit {
                // The laptop waits 15 s. What is not ready by then comes without a picture.
                val thumb = if (SystemClock.elapsedRealtime()<end) runCatching {
                    app.contentResolver.loadThumbnail(ContentUris.withAppendedId(store,r.id),Size(320,320),null)
                }.getOrNull()?.let { link.blob(it,320,true) } else null
                buildJsonObject {
                    put("id",r.id.toString()); put("at",r.at); put("width",r.w); put("height",r.h); put("thumb",thumb ?: JsonNull)
                }
            }
        } }.awaitAll().filter { it["thumb"] !is JsonNull })
    }
    fun open(id: String): Obj {
        val uri = ContentUris.withAppendedId(store,id.toLongOrNull() ?: throw Refused("bad_request"))
        val (name,mime,size) = app.contentResolver.query(uri,arrayOf("_display_name","mime_type","_size"),null,null,null)?.use { c ->
            if (c.moveToFirst()) Triple(c.getString(0),c.getString(1),c.getLong(2)) else null
        } ?: throw Refused("not_found")
        val blob = if (mime in listOf("image/jpeg","image/png","image/webp") && size in 1..(20L shl 20))
            app.contentResolver.openInputStream(uri)?.use { link.blob(it.readBytes(),mime) }
        // Laptops rarely open HEIC, so other kinds and very large ones are converted.
        else link.blob(ImageDecoder.decodeBitmap(ImageDecoder.createSource(app.contentResolver,uri)) { d,info,_ ->
            d.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
            var n = 1
            while (maxOf(info.size.width,info.size.height)/n>4096) n *= 2
            d.setTargetSampleSize(n)
        },4096,true)
        return buildJsonObject { put("blob",blob ?: throw Refused("failed")); put("name",name) }
    }
}

data class DeviceText(val text: String,val mine: Boolean)

class Files(private val app: Tandem,private val link: PhoneLink) {
    val messages = mutableStateListOf<DeviceText>()
    fun rememberText(text: String,mine: Boolean) {
        messages.add(DeviceText(text,mine))
        if (messages.size>60) messages.removeAt(0)
    }
    suspend fun sendMessage(text: String): Boolean {
        if (!link.on("files")) { app.say("File sharing is off"); return false }
        if (text.toByteArray().size>16000) { app.say("Message too long"); return false }
        try {
            link.ask("chat_text") { put("text",text) }
            rememberText(text,true)
            return true
        } catch (e: Refused) {
            app.say(link.sorry(e.code))
            return false
        }
    }
    private class Move(val name: String,val job: Job,val incoming: Boolean)
    private val moves = ConcurrentHashMap<String,Move>()
    /** What the Files page shows, newest first. */
    val rows = mutableStateListOf<Transfer>()
    /** Chosen, but not sent yet. */
    val queue = mutableStateListOf<Pick>()
    private val meters = ConcurrentHashMap<String,Meter>()
    @Synchronized private fun row(id: String,change: (Transfer)->Transfer) {
        val i = rows.indexOfFirst { it.id==id }
        if (i>=0) rows[i] = change(rows[i])
    }
    @Synchronized private fun began(t: Transfer) {
        rows.add(0,t)
        meters[t.id] = Meter()
        if (rows.size>60) rows.lastOrNull { it.over }?.let(rows::remove)
    }
    private fun moved(id: String,sent: Long) {
        val speed = meters[id]?.at(sent,SystemClock.elapsedRealtime())
        row(id) { it.copy(sent=sent,speed=speed ?: it.speed) }
    }
    @Synchronized fun clear(id: String) { rows.removeAll { it.id==id && it.over } }
    fun pick(uris: List<Uri>) {
        for (uri in uris) {
            if (queue.size>=50 || queue.any { it.uri==uri }) continue
            var pick = Pick(uri,"file",null)
            runCatching { app.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME,OpenableColumns.SIZE),null,null,null)?.use {
                if (it.moveToFirst()) pick = Pick(uri,fileName(it.getString(0) ?: "file"),if (it.isNull(1)) null else it.getLong(1))
            } }
            queue.add(pick)
        }
    }
    fun sendAll() {
        if (!app.feed.online) return app.say("Laptop offline")
        if (!link.on("files")) return app.say("File sharing is off")
        val all = queue.map { it.uri }
        queue.clear()
        share(all)
    }
    private val manager get() = app.sys<NotificationManager>()
    private var shownAt = 0L

    private fun note(id: String,name: String,text: String,percent: Int?,ongoing: Boolean) {
        val now = SystemClock.elapsedRealtime()
        if (ongoing && now-shownAt<500) return
        shownAt = now
        if (!manager.areNotificationsEnabled()) return
        val note = Notification.Builder(app,"files").setSmallIcon(R.drawable.orb).setContentTitle(name).setContentText(text)
            .setOngoing(ongoing).setOnlyAlertOnce(true).setAutoCancel(true).setVisibility(Notification.VISIBILITY_PRIVATE)
        if (percent!=null) note.setProgress(100,percent,false)
        else if (!ongoing) note.setContentIntent(PendingIntent.getActivity(app,4,Intent(app,MainActivity::class.java).setAction(FILES),PendingIntent.FLAG_IMMUTABLE))
        manager.notify(id,4,note.build())
    }

    /** Fetches a file the laptop offered. It may still be on its way to the service, so this waits for it. */
    fun receive(id: String,raw: String,size: Long,mime: String?) {
        if (!Regex("[A-Za-z0-9_-]{12,128}").matches(id) || size !in 0..(4L shl 30)) throw Refused("bad_request")
        if (moves.containsKey(id)) return
        if (StatFs(Environment.getExternalStorageDirectory().path).availableBytes<size+(50L shl 20)) throw Refused("too_large")
        val name = fileName(raw)
        began(Transfer(id,name,size,0,true))
        val job = link.scope.launch(Dispatchers.IO,CoroutineStart.LAZY) {
            val type = mime?.takeIf { it.contains('/') && it!="application/octet-stream" }
                ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.',"").lowercase()) ?: "application/octet-stream"
            var uri: Uri? = null
            var ok = false
            var full = false
            try {
                val resolver = app.contentResolver
                uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI,ContentValues().apply {
                    put(MediaStore.Downloads.DISPLAY_NAME,name)
                    put(MediaStore.Downloads.MIME_TYPE,type)
                    put(MediaStore.Downloads.RELATIVE_PATH,Environment.DIRECTORY_DOWNLOADS+"/Tandem")
                    put(MediaStore.Downloads.IS_PENDING,1)
                })
                if (uri==null) full = true
                else {
                    val saved = resolver.openFileDescriptor(uri,"rw")?.use { fd ->
                        FileOutputStream(fd.fileDescriptor).use { fetch(id,name,size,it) }
                    }==true
                    // An empty file also needs a published row before we can promise it was saved.
                    ok = saved && resolver.update(uri,ContentValues().apply { put(MediaStore.Downloads.IS_PENDING,0) },null,null)==1
                }
            } catch (e: CancellationException) { throw e }
            catch (_: Unsaved) { full = true }
            catch (_: IOException) { ok = false }
            catch (_: RuntimeException) { ok = false } // A provider may reject the row or disappear.
            finally {
                moves.remove(id)
                row(id) { it.copy(state=if (ok) "done" else if (isActive) "failed" else "cancelled",uri=uri.takeIf { ok },sent=if (ok) size else it.sent) }
                // Half a file is of no use to anyone.
                if (!ok && uri!=null) try { app.contentResolver.delete(uri,null,null) } catch (_: RuntimeException) { /* Still report the failure. */ }
                if (isActive) note(id,name,if (ok) "Saved to Download/Tandem" else if (full) "Could not save it. Is the phone full?" else "Could not receive it",null,false) else manager.cancel(id,4)
                if (isActive) report(id,name,size,ok,full)
            }
        }
        moves[id] = Move(name,job,true)
        job.start()
    }
    /** Tells the laptop how saving went. The link may be down just now, and the file was saved all the same. */
    private fun report(id: String,name: String,size: Long,ok: Boolean,full: Boolean) = link.scope.launch {
        val m = receipt(id,name,size,ok,full)
        repeat(200) {
            if (app.send(m)) return@launch
            delay(3000)
        }
    }
    private suspend fun fetch(id: String,name: String,size: Long,out: FileOutputStream): Boolean {
        var at = 0L
        var idle = SystemClock.elapsedRealtime()
        val buffer = ByteArray(65536)
        while (at<size) {
            currentCoroutineContext().ensureActive()
            // Ten minutes without a single byte means nobody is sending any more.
            if (SystemClock.elapsedRealtime()-idle>600000) return false
            try {
                link.client.newCall(link.request("/v1/file/$id").header("Range","bytes=$at-").header("Tandem-Receipt","1").build()).execute().use { r ->
                    if (r.code==404 || r.code==403 || r.code==410) return false
                    if (r.code==206 && r.header("Content-Range")?.startsWith("bytes $at-")==true) {
                        val input = r.body!!.byteStream()
                        while (true) {
                            val n = input.read(buffer)
                            if (n<0) break
                            currentCoroutineContext().ensureActive()
                            if (at+n>size) return false
                            // Trying again would not make room.
                            try { out.write(buffer,0,n) } catch (e: IOException) { throw Unsaved(e) }
                            at += n
                            idle = SystemClock.elapsedRealtime()
                            moved(id,at)
                            note(id,name,"Receiving from laptop",(at*100/size).toInt(),true)
                        }
                    }
                }
            } catch (e: Unsaved) { throw e } catch (_: IOException) {} catch (_: Refused) {}
            if (at<size) delay(700)
        }
        try { out.fd.sync() } catch (e: IOException) { throw Unsaved(e) }
        return true
    }

    /** Sends files another app shared. They are opened right away: the permission to read them ends with the share screen. */
    fun share(uris: List<Uri>) {
        for (uri in uris.take(50)) {
            // Only other apps' content. A path, or our own files, would let any app send this app's private data.
            if (uri.scheme!="content" || uri.authority?.substringAfterLast('@')=="${app.packageName}.files") {
                app.say("That can’t be sent")
                continue
            }
            var name = "file"
            runCatching { app.contentResolver.query(uri,arrayOf(OpenableColumns.DISPLAY_NAME),null,null,null)?.use {
                if (it.moveToFirst()) it.getString(0)?.let { s -> name = fileName(s) }
            } }
            val fd = runCatching { app.contentResolver.openFileDescriptor(uri,"r") }.getOrNull()
            if (fd==null) app.say("Could not open $name") else upload(fd,name,app.contentResolver.getType(uri) ?: "application/octet-stream")
        }
    }
    private fun upload(source: ParcelFileDescriptor,name: String,mime: String) {
        val id = UUID.randomUUID().toString()
        began(Transfer(id,name,source.statSize.takeIf { it>=0 },0,false))
        val job = link.scope.launch(Dispatchers.IO,CoroutineStart.LAZY) {
            var copy: File? = null
            var problem: String? = null
            try {
                source.use {
                    val fd = if (source.statSize>=0) source else {
                        // Some apps stream a file without saying how long it is. Sending needs its size, so keep a copy first.
                        val spare = File.createTempFile("send",null,app.cacheDir).also { copy = it }
                        FileInputStream(source.fileDescriptor).use { i -> spare.outputStream().use(i::copyTo) }
                        ParcelFileDescriptor.open(spare,ParcelFileDescriptor.MODE_READ_ONLY)
                    }
                    fd.use { push(id,it,name,mime) }
                }
            } catch (e: Refused) { problem = link.sorry(e.code) } catch (_: IOException) { problem = "Could not send it" } finally {
                copy?.delete()
                moves.remove(id)
                row(id) { it.copy(state=if (!isActive) "cancelled" else if (problem==null) "done" else "failed") }
                if (isActive) {
                    note(id,name,problem ?: "Sent to laptop",null,false)
                    withContext(Dispatchers.Main) { app.say(problem ?: "Sent $name") }
                } else manager.cancel(id,4)
            }
        }
        moves[id] = Move(name,job,false)
        job.start()
    }
    private suspend fun push(id: String,fd: ParcelFileDescriptor,name: String,mime: String) {
        val size = fd.statSize
        if (size<0) throw IOException("No size")
        if (size>4L shl 30) throw Refused("too_large")
        row(id) { it.copy(size=size) }
        link.ask("offer_file") { put("transfer_id",id); put("name",name); put("size",size); put("mime",mime) }
        val channel = FileInputStream(fd.fileDescriptor).channel
        var at = 0L
        var failures = 0
        while (at<size) {
            currentCoroutineContext().ensureActive()
            val start = at
            val length = minOf(step,size-start)
            val body = object: RequestBody() {
                override fun contentType() = "application/octet-stream".toMediaType()
                override fun contentLength() = length
                override fun writeTo(sink: BufferedSink) {
                    val buffer = ByteBuffer.allocate(65536)
                    var done = 0L
                    while (done<length) {
                        buffer.clear().limit(minOf(65536L,length-done).toInt())
                        val n = channel.read(buffer,start+done)
                        if (n<=0) throw IOException("The file got shorter")
                        sink.write(buffer.array(),0,n)
                        done += n
                    }
                }
            }
            try {
                link.client.newCall(link.request("/v1/file/$id").header("Content-Range",chunk(start,size)).put(body).build()).execute().use { r ->
                    if (r.code in listOf(403,404,410)) throw Refused("cancelled")
                    val told = if (r.code==409) parse(r.body?.string().orEmpty()).long("offset") else null
                    // An answer got lost on the way, and the laptop knows better how much it has.
                    if (told!=null && told in 0..size) at = told
                    else if (r.isSuccessful) at += length
                    else throw IOException("HTTP ${r.code}")
                }
                failures = 0
                moved(id,at)
                note(id,name,"Sending to laptop",(at*100/size).toInt(),true)
            } catch (e: IOException) {
                // About five minutes of trying covers a walk between two networks.
                if (++failures>60) throw e
                delay(5000)
            }
        }
    }
    /** The laptop called it off. */
    fun cancel(id: String?) { moves.remove(id ?: return)?.job?.cancel() }
    /** Called off here, so the laptop has to hear about it. */
    fun stop(id: String) {
        cancel(id)
        app.send(frame("transfer_cancel") { put("id",id) })
    }

    fun shareText(text: String,done: String = "Sent to your laptop’s clipboard") {
        takesText(text)?.let { return app.say(it) }
        link.tell("clipboard",done) { put("text",text) }
    }
    /** Why this text cannot go to the laptop's clipboard, or null when it can. */
    fun takesText(text: String) = when {
        text.isBlank() -> "Nothing to send"
        !app.feed.online -> "Laptop offline"
        !link.on("clipboard") -> "Clipboard sharing is off"
        text.toByteArray().size>16000 -> "That text is too long to send"
        else -> null
    }
    /** Android lets an app read the clipboard only while it is in front. */
    fun shareClipboard() {
        if (!link.on("clipboard")) return app.say("Clipboard sharing is off")
        val clip = app.sys<ClipboardManager>().primaryClip
        if (clip==null || clip.itemCount==0) return app.say("The clipboard is empty")
        if (clip.description.extras?.getBoolean("android.content.extra.IS_SENSITIVE",false)==true)
            return app.say("This looks like a password, so it stays here")
        val item = clip.getItemAt(0)
        val uri = item.uri
        if (uri!=null && clip.description.hasMimeType("image/*")) {
            val stream = runCatching { app.contentResolver.openInputStream(uri) }.getOrNull() ?: return app.say("Could not read the picture")
            link.scope.launch {
                val blob = withContext(Dispatchers.IO) { runCatching { stream.use(BitmapFactory::decodeStream) }.getOrNull()?.let { link.blob(it,4096) } }
                if (blob==null) app.say("Could not send the picture")
                else link.tell("clipboard","Picture sent to your laptop’s clipboard") { put("image",blob) }
            }
        } else shareText(item.coerceToText(app).toString())
    }
    /** Puts what the laptop copied on this phone's clipboard. */
    suspend fun paste(m: Obj) {
        val text = m.str("text")
        val clip = if (text!=null) ClipData.newPlainText("From your laptop",text) else {
            val hash = m.obj("image").str("hash")?.takeIf { Regex("[0-9a-f]{64}").matches(it) } ?: throw Refused("bad_request")
            val bytes = link.client.newCall(link.request("/v1/blob/$hash").build()).execute().use { r ->
                if (!r.isSuccessful || (r.body?.contentLength() ?: 0)>20L shl 20) throw Refused("not_found")
                r.body!!.bytes()
            }
            if (sha256(bytes)!=hash) throw Refused("failed")
            val folder = File(app.cacheDir,"clip").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
            val file = File(folder,"$hash."+(MimeTypeMap.getSingleton().getExtensionFromMimeType(m.obj("image").str("mime")) ?: "png"))
            file.writeBytes(bytes)
            ClipData.newUri(app.contentResolver,"From your laptop",FileProvider.getUriForFile(app,"${app.packageName}.files",file))
        }
        withContext(Dispatchers.Main) { app.sys<ClipboardManager>().setPrimaryClip(clip) }
    }
}

/** The "Send to laptop" entry in Android's share sheet, and the clipboard tile. It shows nothing and closes at once. */
class ShareActivity : Activity() {
    private var clipboard = false
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        if (state!=null) return finish()
        if (!app.feed.online) {
            tell(if (app.host==null) "Pair your laptop first" else "Your laptop isn’t connected")
            return finish()
        }
        if (intent.action==CLIPBOARD) {
            clipboard = true
            return
        }
        val uris = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(androidx.core.content.IntentCompat.getParcelableExtra(intent,Intent.EXTRA_STREAM,Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> androidx.core.content.IntentCompat.getParcelableArrayListExtra(intent,Intent.EXTRA_STREAM,Uri::class.java).orEmpty()
            else -> emptyList()
        }
        val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)
        when {
            uris.isNotEmpty() && !app.link.on("files") -> tell("File sharing is off")
            uris.isNotEmpty() -> {
                app.link.files.share(uris)
                tell("Sending to your laptop")
            }
            text!=null && app.link.on("clipboard") -> {
                app.link.files.shareText(text.toString())
                tell("Sent to your laptop’s clipboard")
            }
            else -> tell("Nothing to send")
        }
        finish()
    }
    override fun onWindowFocusChanged(focus: Boolean) {
        super.onWindowFocusChanged(focus)
        if (!focus || !clipboard) return
        clipboard = false
        app.link.files.shareClipboard()
        tell("Clipboard sent")
        finish()
    }
    private fun tell(s: String) = android.widget.Toast.makeText(this,s,android.widget.Toast.LENGTH_SHORT).show()
    companion object { const val CLIPBOARD = "dev.tandem.app.CLIPBOARD" }
}
class ClipTile : android.service.quicksettings.TileService() {
    override fun onClick() {
        val intent = Intent(this,ShareActivity::class.java).setAction(ShareActivity.CLIPBOARD).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT>=34) startActivityAndCollapse(PendingIntent.getActivity(this,5,intent,PendingIntent.FLAG_IMMUTABLE))
        else @Suppress("DEPRECATION","StartActivityAndCollapseDeprecated") startActivityAndCollapse(intent)
    }
}
