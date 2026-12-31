package dev.tandem.app

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Bundle
import android.speech.*
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.AlertDialog
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.unit.dp

/** Puts [more] after [text] the way a person would: one space, unless there is one already. */
internal fun joined(text: String,more: String): String {
    val next = more.trim()
    return if (next.isEmpty()) text else if (text.isBlank()) next else text.trimEnd()+" "+next
}

/**
 * Speech to text by the phone itself. Tandem never records or keeps sound. The recogniser that works without
 * the internet comes first. Some phones lack it or its language, and then the phone's usual one is used, and the screen says so.
 */
class Dictation(private val context: Context,private val heard: (String)->Unit) {
    var listening by mutableStateOf(false)
        private set
    /** What it has understood so far of the sentence being spoken. */
    var partial by mutableStateOf("")
        private set
    var problem by mutableStateOf<String?>(null)
        private set
    var level by mutableFloatStateOf(0f)
        private set
    var private by mutableStateOf(SpeechRecognizer.isOnDeviceRecognitionAvailable(context))
        private set
    private var engine: SpeechRecognizer? = null

    var talking by mutableStateOf(false)
        private set
    fun start() {
        talking = false
        stop()
        problem = null
        if (!private && !SpeechRecognizer.isRecognitionAvailable(context)) {
            problem = "This phone has no speech recognition. The microphone on your keyboard may work."
            return
        }
        val e = if (private) SpeechRecognizer.createOnDeviceSpeechRecognizer(context) else SpeechRecognizer.createSpeechRecognizer(context)
        engine = e
        e.setRecognitionListener(object: RecognitionListener {
            private fun best(b: Bundle?) = b?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull().orEmpty()
            override fun onReadyForSpeech(params: Bundle?) { if (engine===e) listening = true }
            override fun onPartialResults(results: Bundle?) { if (engine===e) partial = best(results) }
            override fun onResults(results: Bundle?) {
                if (engine!==e) return
                val said = best(results).ifBlank { partial }
                stop()
                if (said.isNotBlank()) heard(said) else problem = "Nothing was heard"
            }
            override fun onError(code: Int) {
                if (engine!==e) return
                // What was understood before it failed is still worth keeping.
                val said = partial
                stop()
                if (said.isNotBlank()) return heard(said)
                if (private && (code==SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE || code==SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED)) {
                    private = false
                    return start()
                }
                problem = when (code) {
                    SpeechRecognizer.ERROR_NO_MATCH,SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "Nothing was heard"
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Android has not allowed the microphone"
                    SpeechRecognizer.ERROR_NETWORK,SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "Speech recognition needs the internet on this phone"
                    else -> "Speech recognition stopped. Try again."
                }
            }
            override fun onRmsChanged(rms: Float) { if (engine===e) level = ((rms+2)/12).coerceIn(0f,1f) }
            override fun onBeginningOfSpeech() { if (engine===e) talking = true }
            override fun onEndOfSpeech() { if (engine===e) talking = false }
            override fun onBufferReceived(buffer: ByteArray?) {}
            override fun onEvent(type: Int,params: Bundle?) {}
        })
        listening = true
        e.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL,RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS,true)
            // Time to think in the middle of a sentence. A recogniser may ignore it.
            .putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS,2500L))
    }
    /** Finishes the sentence. The words arrive a moment later. */
    fun finish() { engine?.stopListening() }
    fun stop() {
        val old = engine
        engine = null
        old?.destroy()
        talking = false
        listening = false
        partial = ""
        level = 0f
    }
}

/** Speak, read it back, change it, and only then use it. [send] also presses Enter, where that makes sense. */
@Composable fun Dictate(close: ()->Unit,use: (String)->Unit,send: ((String)->Unit)?=null) {
    val app = appState.current
    val p = palette.current
    var words by remember { mutableStateOf("") }
    val ear = remember { Dictation(app) { words = joined(words,it) } }
    var refused by remember { mutableStateOf(false) }
    val ask = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { if (it) ear.start() else refused = true }
    fun listen() {
        app.buzz(10)
        if (app.checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED) ear.start() else ask.launch(Manifest.permission.RECORD_AUDIO)
    }
    LaunchedEffect(Unit) { listen() }
    LaunchedEffect(app.visible) { if (!app.visible) ear.stop() }
    DisposableEffect(Unit) { onDispose { ear.stop() } }
    AlertDialog(onDismissRequest=close,containerColor=p.card,title={ T(if (ear.listening && ear.talking) "Hearing you" else if (ear.listening) "Listening" else "Check the words",20,w=600) },text={
        Column(fill,Arrangement.spacedBy(12.dp),Alignment.CenterHorizontally) {
            if (ear.listening) Orb((84+ear.level*20).toInt(),"listening",p.acc)
            Field(if (ear.listening) joined(words,ear.partial) else words,{ if (!ear.listening && it.length<=8000) words = it },"What you say",lines=6)
            val note = if (refused) "Allow the microphone for Tandem in Android’s settings" else ear.problem
                ?: if (ear.private) "Turned into text on this phone" else "Your phone’s speech service does this. It may send the sound to its maker."
            T(note,13,p.dim,center=true)
            if (ear.listening) Chip("Done") { ear.finish() } else Chip(if (words.isEmpty()) "Speak" else "Say more") { listen() }
        }
    },confirmButton={ Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
        val ready = words.isNotBlank() && !ear.listening
        Chip("Insert",ready) { if (ready) use(words) }
        if (send!=null) Chip("Send",ready) { if (ready) send(words) }
    } },dismissButton={ Chip("Cancel",action=close) })
}
