package dev.tandem.app

import android.hardware.biometrics.BiometricPrompt
import android.os.*
import android.security.keystore.*
import android.util.Base64
import androidx.compose.runtime.*
import java.security.*
import java.security.spec.ECGenParameterSpec
import java.util.concurrent.TimeUnit
import kotlinx.serialization.json.*
import okhttp3.*
import okio.ByteString
import okio.ByteString.Companion.toByteString
import org.connectbot.terminal.*

/** The key that opens a terminal. It lives in the phone's secure hardware and wants a fingerprint for every single use. */
private object TerminalKey {
    private const val NAME = "tandem.terminal.v1"
    private fun store() = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
    fun exists() = runCatching { store().containsAlias(NAME) }.getOrDefault(false)
    fun make(): String {
        fun create(strong: Boolean) = KeyPairGenerator.getInstance(KeyProperties.KEY_ALGORITHM_EC,"AndroidKeyStore").apply {
            initialize(KeyGenParameterSpec.Builder(NAME,KeyProperties.PURPOSE_SIGN)
                .setAlgorithmParameterSpec(ECGenParameterSpec("secp256r1"))
                .setDigests(KeyProperties.DIGEST_SHA256)
                .setUserAuthenticationRequired(true)
                .setUserAuthenticationParameters(0,KeyProperties.AUTH_BIOMETRIC_STRONG or KeyProperties.AUTH_DEVICE_CREDENTIAL)
                .setIsStrongBoxBacked(strong).build())
        }.generateKeyPair()
        val pair = try { create(true) } catch (_: StrongBoxUnavailableException) { create(false) }
        return Base64.encodeToString(pair.public.encoded,Base64.NO_WRAP)
    }
    fun signer(): Signature = Signature.getInstance("SHA256withECDSA").apply { initSign(store().getKey(NAME,null) as PrivateKey) }
    fun forget() { runCatching { store().deleteEntry(NAME) } }
}

/** Ctrl and Alt on the key row: one tap holds for the next key, two quick taps lock. */
class StickyKeys : ModifierManager {
    enum class Hold { Off,Once,Locked }
    var ctrl by mutableStateOf(Hold.Off)
        private set
    var alt by mutableStateOf(Hold.Off)
        private set
    private var tapped = 0L
    private fun next(now: Hold,at: Long): Hold {
        val quick = at-tapped<350
        tapped = at
        return when (now) {
            Hold.Off -> Hold.Once
            Hold.Once -> if (quick) Hold.Locked else Hold.Off
            Hold.Locked -> Hold.Off
        }
    }
    fun tapCtrl(at: Long) { ctrl = next(ctrl,at) }
    fun tapAlt(at: Long) { alt = next(alt,at) }
    override fun isCtrlActive() = ctrl!=Hold.Off
    override fun isAltActive() = alt!=Hold.Off
    override fun isShiftActive() = false
    override fun clearTransients() {
        if (ctrl==Hold.Once) ctrl = Hold.Off
        if (alt==Hold.Once) alt = Hold.Off
    }
    /** As the emulator wants them: Shift 1, Alt 2, Ctrl 4. */
    val mask get() = (if (isAltActive()) 2 else 0)+(if (isCtrlActive()) 4 else 0)
}
fun challenge(device: String,nonce: String) = "tandem-terminal-open-v1\n$device\n$nonce".toByteArray()
fun ending(code: String?) = when (code) {
    "not_allowed" -> "Your laptop doesn’t allow this phone to open a terminal"
    "busy" -> "Two terminals are open already. Close one first."
    "no_session" -> "That session has ended"
    "no_folder" -> "That folder is gone"
    "too_many" -> "Too many sessions are running. End one first."
    "gone" -> "That took longer than 30 seconds. Try again."
    "idle" -> "Closed after 15 minutes without typing"
    "ended" -> "Ended on your laptop"
    "exited" -> "The shell has ended"
    "away" -> "Paused while you were away"
    "lost" -> "Connection lost"
    else -> "The terminal could not be opened"
}

/** What to open: a session that is there, or a new one with a tool in a folder. With neither, the one from before there were several. */
data class Ask(val session: String? = null,val start: String? = null,val folder: String? = null)
fun sessionName(kind: String?) = when (kind) { "claude" -> "Claude"; "codex" -> "Codex"; else -> "Terminal" }

/** One terminal on the laptop. The screen can come and go; the shell itself lives in tmux on the laptop. */
class TerminalLink(private val app: Tandem,private val client: OkHttpClient) {
    enum class Phase { Closed,Connecting,Fingerprint,Open }
    var phase by mutableStateOf(Phase.Closed)
        private set
    var ended by mutableStateOf<String?>(null)
        private set
    var persistent by mutableStateOf(false)
        private set
    /** What is open now, or was last. */
    var ask by mutableStateOf(Ask())
        private set
    /** Closed by itself while in use, so the screen may open it again without being asked. Once, or a bad line would ask for a finger for ever. */
    var unfinished = false
        private set
    val keys = StickyKeys()
    var emulator by mutableStateOf<TerminalEmulator?>(null)
        private set
    private var socket: WebSocket? = null
    private var signing: CancellationSignal? = null
    private val main = Handler(Looper.getMainLooper())
    private var fake: FakeShell? = null

    /** Shows this phone's key to the laptop, where somebody has to allow it. */
    fun ask() {
        val key = runCatching { TerminalKey.make() }.getOrElse {
            app.say("Set a screen lock first")
            return
        }
        if (!app.send(frame("terminal_ask") { put("public_key",key) })) app.say("Laptop offline")
    }
    fun open(activity: MainActivity,want: Ask=ask) {
        if (phase!=Phase.Closed) return
        ask = want
        ended = null
        unfinished = false
        if (emulator==null) emulator = TerminalEmulatorFactory.create(onKeyboardInput=::type,onResize=::resized,maxScrollbackLines=4000)
        if (app.demo) {
            phase = Phase.Open
            fake = FakeShell { emulator?.writeInput(it.toByteArray()) }
            return
        }
        if (!TerminalKey.exists()) return stop("not_allowed")
        phase = Phase.Connecting
        val (request,token) = app.door("/v1/term") ?: return stop("lost")
        socket = client.newBuilder().pingInterval(15,TimeUnit.SECONDS).readTimeout(0,TimeUnit.SECONDS).build().newWebSocket(request,object: WebSocketListener() {
            override fun onOpen(ws: WebSocket,response: Response) {
                ws.send(buildJsonObject { put("type","hello"); put("token",token); put("protocol",1) }.toString())
            }
            override fun onMessage(ws: WebSocket,bytes: ByteString) {
                val data = bytes.toByteArray()
                here(ws) { emulator?.writeInput(data) }
            }
            override fun onMessage(ws: WebSocket,text: String) {
                val m = parse(text)
                here(ws) {
                    when (m.str("type")) {
                        "challenge" -> sign(activity,ws,m.str("device_id").orEmpty(),m.str("nonce").orEmpty())
                        "opened" -> {
                            persistent = m.flag("persistent")==true
                            // From here on it is this one, not another new one.
                            m.str("session")?.let { ask = ask.copy(session=it) }
                            phase = Phase.Open
                            emulator?.dimensions?.let(::resized)
                        }
                        "exit" -> stop(m.str("reason"))
                        "error" -> stop(m.str("code"))
                    }
                }
            }
            override fun onClosing(ws: WebSocket,code: Int,reason: String) = here(ws) { stop(if (code==4401 || code==4403) "not_allowed" else "lost") }
            override fun onFailure(ws: WebSocket,t: Throwable,response: Response?) = here(ws) { stop("lost") }
        })
    }
    private fun here(ws: WebSocket,work: ()->Unit) { main.post { if (socket===ws) work() } }

    private fun sign(activity: MainActivity,ws: WebSocket,device: String,nonce: String) {
        val signer = try { TerminalKey.signer() } catch (_: GeneralSecurityException) {
            // A new fingerprint or a removed screen lock makes the old key useless, for good reason.
            TerminalKey.forget()
            ask()
            return stop("not_allowed")
        }
        phase = Phase.Fingerprint
        val signal = CancellationSignal()
        signing = signal
        try {
            BiometricPrompt.Builder(activity).setTitle("Open a terminal on your laptop?")
                .setAllowedAuthenticators(activity.sensors).setConfirmationRequired(true).build()
                .authenticate(BiometricPrompt.CryptoObject(signer),signal,activity.mainExecutor,object: BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        if (signing!==signal || socket!==ws) return
                        signing = null
                        val signed = runCatching { requireNotNull(result.cryptoObject?.signature).run { update(challenge(device,nonce)); sign() } }
                            .getOrNull() ?: return stop("failed")
                        phase = Phase.Connecting
                        val size = emulator?.dimensions
                        ws.send(frame("open") {
                            put("signature",Base64.encodeToString(signed,Base64.NO_WRAP))
                            put("cols",(size?.columns ?: 80).coerceIn(20,500))
                            put("rows",(size?.rows ?: 24).coerceIn(5,200))
                            if (ask.session!=null) put("session",ask.session)
                            else if (ask.start!=null) {
                                put("start",ask.start)
                                ask.folder?.let { put("folder",it) }
                            }
                        }.toString())
                    }
                    override fun onAuthenticationError(errorCode: Int,errString: CharSequence) {
                        if (signing===signal) stop(null)
                    }
                })
        } catch (_: RuntimeException) { stop("failed") }
    }
    var voice by mutableStateOf(false)
    private val shortcut = VoiceShortcut()
    private fun type(bytes: ByteArray) {
        if (shortcut.consume(bytes)) {
            // The agent already echoed the shortcut. Erase only those six ASCII characters.
            forward(ByteArray(6) { 127 })
            main.post { if (phase==Phase.Open) voice = true }
            return
        }
        forward(bytes)
    }
    private fun forward(bytes: ByteArray) {
        fake?.type(bytes)
        // The laptop takes up to 64 KiB at a time.
        if (phase==Phase.Open) for (at in bytes.indices step 32768) socket?.send(bytes.toByteString(at,minOf(32768,bytes.size-at)))
    }
    private fun resized(size: TerminalDimensions) {
        if (phase==Phase.Open) socket?.send(frame("resize") {
            put("cols",size.columns.coerceIn(20,500))
            put("rows",size.rows.coerceIn(5,200))
        }.toString())
    }
    /** [why] is null when the person closed it themselves. */
    fun stop(why: String?) {
        voice = false
        shortcut.reset()
        signing?.also { signing = null; it.cancel() }
        socket?.close(1000,null)
        socket = null
        fake = null
        if (phase!=Phase.Closed || why!=null) ended = why
        unfinished = phase==Phase.Open && persistent && (why=="away" || why=="lost" || why=="idle")
        phase = Phase.Closed
        // What was on screen may be private, so it goes with the connection.
        emulator?.close()
        emulator = null
    }
    fun forget() {
        stop(null)
        TerminalKey.forget()
    }
    private val leave = Runnable { if (phase!=Phase.Closed) stop("away") }
    fun seen(visible: Boolean) {
        main.removeCallbacks(leave)
        // The fingerprint prompt itself covers the app for a moment, so this is not immediate.
        if (!visible) main.postDelayed(leave,60000)
    }
}

/** The demo's own list. */
val demoSessions: Obj = parse("""{"persistent":true,"folders":["~","~/web-shop","~/notes"],"sessions":[
    {"id":"tandem-1","kind":"claude","folder":"~/web-shop","used":1},
    {"id":"tandem-2","kind":"codex","folder":"~/notes","used":1},
    {"id":"tandem-3","kind":"claude","ended":true,"folder":"~","used":1}]}""")!!

/** What the demo shows instead of a shell. It runs nothing. */
class FakeShell(private val show: (String)->Unit) {
    private val line = StringBuilder()
    private val prompt = "\u001b[1;32mdemo\u001b[0m:\u001b[1;34m~/web-shop\u001b[0m$ "
    init { show("\u001b[2mThis is a demo. Nothing you type runs.\u001b[0m\r\nTry: help, ls, test\r\n\r\n$prompt") }
    fun type(bytes: ByteArray) {
        for (c in bytes.decodeToString()) when {
            c=='\r' -> {
                val said = answer(line.toString().trim())
                line.clear()
                show("\r\n"+said+prompt)
            }
            c=='\u007f' || c=='\b' -> if (line.isNotEmpty()) {
                line.deleteAt(line.lastIndex)
                show("\b \b")
            }
            c=='\u0003' -> {
                line.clear()
                show("^C\r\n$prompt")
            }
            c>=' ' && line.length<200 -> {
                line.append(c)
                show(c.toString())
            }
        }
    }
    private fun answer(command: String) = when (command) {
        "" -> ""
        "help" -> "help  ls  test\r\n"
        "ls" -> "\u001b[1;34msrc\u001b[0m  \u001b[1;34mtests\u001b[0m  package.json  README.md\r\n"
        "test" -> " \u001b[32m✓\u001b[0m signs in\r\n \u001b[32m✓\u001b[0m wrong password\r\n \u001b[31m✗\u001b[0m expired link\r\n\r\n32 passed, 2 failed\r\n"
        else -> "This is a demo, so nothing ran.\r\n"
    }
}

// Track only a prefix of the shortcut, never the rest of a command or a pasted script.
internal class VoiceShortcut {
    private val command = "/voice"
    private var matched = 0
    fun reset() { matched = 0 }
    fun consume(bytes: ByteArray): Boolean {
        for (b in bytes) {
            when (val c = b.toInt().toChar()) {
                '\r','\n' -> {
                    val open = matched == command.length && bytes.size == 1
                    reset()
                    if (open) return true
                }
                '\u007f','\b' -> if (matched > 0) matched--
                else -> matched = if (command.getOrNull(matched) == c.lowercaseChar()) matched+1 else -1
            }
        }
        return false
    }
}
