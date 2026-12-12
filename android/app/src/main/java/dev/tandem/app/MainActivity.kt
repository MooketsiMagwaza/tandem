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

import android.Manifest
import android.animation.ValueAnimator
import android.app.*
import android.content.*
import android.hardware.biometrics.*
import android.os.*
import android.os.Build.VERSION.SDK_INT
import android.view.WindowManager
import androidx.activity.compose.*
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.FragmentActivity
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults

import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.*
import androidx.compose.ui.window.DialogProperties
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanOptions

class MainActivity : FragmentActivity() {
    private var cancel: CancellationSignal? = null
    private val sensors = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (!it) app.say("Notifications disabled")
        app.reconcile()
    }
    private val qr = registerForActivityResult(ScanContract()) { result ->
        result.contents?.let {
            val data = scan(it)
            if (data==null) app.say("Invalid pairing QR") else app.pair(data.first,data.second)
        }
        if (result.originalIntent?.getBooleanExtra("MISSING_CAMERA_PERMISSION",false)==true)
            app.say("Allow camera access or enter the code")
    }
    fun protect(secure: Boolean) {
        val flag = WindowManager.LayoutParams.FLAG_SECURE
        if ((window.attributes.flags and flag != 0)==secure) return
        if (secure) window.addFlags(flag) else window.clearFlags(flag)
    }
    fun requestAlerts() {
        if (Build.VERSION.SDK_INT>=33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=android.content.pm.PackageManager.PERMISSION_GRANTED)
            notifications.launch(Manifest.permission.POST_NOTIFICATIONS)
    }
    fun authenticate(a: Obj) {
        if (sys<BiometricManager>().canAuthenticate(sensors)!=BiometricManager.BIOMETRIC_SUCCESS) {
            app.say("Set a device lock to approve")
            return
        }
        cancel?.cancel()
        val signal = CancellationSignal()
        cancel = signal
        try {
            BiometricPrompt.Builder(this).setTitle("Approve this request?")
                .setAllowedAuthenticators(sensors).setConfirmationRequired(true).build()
                .authenticate(signal,mainExecutor,object: BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        if (cancel!==signal || signal.isCanceled) return
                        cancel = null
                        if (app.visible) app.decide(a,true)
                    }
                    override fun onAuthenticationError(errorCode: Int,errString: CharSequence) {
                        if (cancel===signal) {
                            cancel = null
                            app.say(errString.toString())
                        }
                    }
                })
        } catch (_: RuntimeException) { app.say("Cannot authenticate") }
    }
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        enableEdgeToEdge()

        window.attributes = window.attributes.apply { preferredRefreshRate = 120f }
        setContent {
            val app = this@MainActivity.app
            val prefs = app.look
            var motion by remember { mutableStateOf(ValueAnimator.areAnimatorsEnabled()) }
            DisposableEffect(Unit) {
                val release = if (SDK_INT>=33) observeScale { motion = it } else null
                onDispose { release?.invoke() }
            }
            LaunchedEffect(app.host) {
                if (app.host!=null && app.stay && !app.prefs.contains("asked")) {
                    app.toggle("asked",true)
                    requestAlerts()
                }
            }
            val rev = app.revision
            val block = app.host!=null && !app.demo && !app.feed.demo && prefs.getBoolean("block",true)
            if (app.host!=null || app.demo) SideEffect { protect(block) }
            val p = remember(rev,motion,app.visible) {
                Palette(prefs.getInt("theme",0),prefs.getInt("ground",0),prefs.getInt("shape",0),
                    prefs.getInt("cols",54),if (motion && app.visible && ValueAnimator.areAnimatorsEnabled())
                        prefs.getFloat("speed",1f).toDouble() else 0.0)
            }
            var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
            LaunchedEffect(app.visible) {
                while (app.visible) {
                    now = System.currentTimeMillis()
                    delay(1000)
                }
            }
            CompositionLocalProvider(palette provides p,appState provides app,clock provides now) {
                Box(Modifier.fillMaxSize().background(p.bg).windowInsetsPadding(WindowInsets.safeDrawing)) {
                    if (app.host==null && !app.demo) PairScreen {
                        runCatching { qr.launch(ScanOptions().setDesiredBarcodeFormats(ScanOptions.QR_CODE)
                            .setPrompt("Scan the Tandem QR").setBeepEnabled(false).setOrientationLocked(false)) }
                            .onFailure { app.say("Camera unavailable. Enter a code.") }
                    } else Dashboard()
                    ToastPill(app.notice)
                }
            }
        }
    }
    override fun onStart() {
        super.onStart()
        app.visible = true
        app.revision++
        app.reconcile()
    }
    override fun onStop() {
        app.visible = false
        app.reconcile()
        super.onStop()
    }
    override fun onDestroy() {
        cancel?.cancel()
        super.onDestroy()
    }
}
@Composable internal fun PairScreen(scanNow: ()->Unit) {
    val app = appState.current
    val p = palette.current
    var host by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    val owner = requireNotNull(androidx.activity.compose.LocalActivity.current as? MainActivity)
    SideEffect { owner.protect(code.isNotEmpty() || app.busy) }
    Column(fill.verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=40.dp)) {
        Column(fill.panel(p.field,40).padding(22.dp)) {
            Orb(84,"work",p.fink)
            T("Tandem",34,p.fink,600,ls=-0.035f)
            T("Pair your laptop over Tailscale. Open pairing on your laptop for a QR or code.",16,p.fink)
        }
        Section("Stay connected")
        T("After pairing, Tandem keeps a connection open for alerts and shares phone stats in the background. Turn it off in Look to connect only while the app is open.",15,p.dim)
        Space(14)
        if (app.busy) T("Pairing…") else {
            Chip("Scan QR",true) { scanNow() }
            Space(16)
            val style = OutlinedTextFieldDefaults.colors(focusedTextColor=p.ink,unfocusedTextColor=p.ink,
                focusedBorderColor=p.acc,unfocusedBorderColor=p.dim,cursorColor=p.acc)
            OutlinedTextField(host,{ host=it },fill,singleLine=true,colors=style,
                label={ T("Tailscale IP or .ts.net name",14,p.dim) },keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Uri,autoCorrectEnabled=false))
            Space(8)
            OutlinedTextField(code,{ owner.protect(it.isNotEmpty()); code=it },fill,singleLine=true,colors=style,visualTransformation=PasswordVisualTransformation(),
                label={ T("Pairing code",14,p.dim) },keyboardOptions=KeyboardOptions(keyboardType=KeyboardType.Password,autoCorrectEnabled=false))
            Space(14)
            Row(horizontalArrangement=Arrangement.spacedBy(8.dp)) {
                Chip("Pair",true) { app.pair(host,code) }
                Chip("Try the demo") { app.tryDemo() }
            }
        }
    }
}

@Composable fun Dashboard(initialTab: Int=0) {
    val app = appState.current
    val p = palette.current
    val feed = app.feed
    var tab by remember { mutableIntStateOf(initialTab) }
    var direction by remember { mutableIntStateOf(0) }
    var editing by remember { mutableStateOf(false) }
    var mode by remember { mutableIntStateOf(app.look.getInt("mode",0)) }
    val scrolls = listOf(rememberScrollState(),rememberScrollState(),rememberScrollState(),rememberScrollState(),rememberScrollState())
    var selected by remember { mutableStateOf<String?>(null) }
    val bounds = remember { mutableMapOf<String,Rect>() }
    var root by remember { mutableStateOf(Offset.Zero) }
    val scope = rememberCoroutineScope()
    val expansion = remember { Animatable(0f) }
    var closing by remember { mutableStateOf(false) }
    fun navigate(i: Int) {
        app.buzz(8)
        direction = i.compareTo(tab)
        tab = i
        if (i!=0) editing = false
    }
    fun showAgent(id: String) {
        selected = id
        scope.launch {
            expansion.snapTo(0f)
            expansion.animateTo(1f,tween(p.ms(480),easing=CubicBezierEasing(0.2f,0.9f,0.25f,1f)))
        }
    }
    fun close() {
        closing = true
        scope.launch {
            expansion.animateTo(0f,tween(p.ms(340),easing=FastOutSlowInEasing))
            selected = null
            closing = false
        }
    }
    val detail = feed.agents?.find { it.str("id")==selected }
    LaunchedEffect(detail==null) { if (detail==null) selected = null }
    if (detail!=null) {
        PredictiveBackHandler { events ->
            try {
                events.collect { expansion.snapTo(if (p.speed>0) 1f-it.progress else 1f) }
                close()
            } catch (_: CancellationException) {
                withContext(NonCancellable) { expansion.animateTo(1f,tween(p.ms(340))) }
            }
        }
    } else androidx.activity.compose.BackHandler(editing || tab!=0) {
        if (editing) editing = false else navigate(0)
    }
    val demo = app.demo || feed.demo
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().onGloballyPositioned { root = it.positionInRoot() }) {
            val covered = detail!=null && !closing
            CompositionLocalProvider(enter provides direction,palette provides if (covered) p.copy(speed=0.0) else p) {
                key(tab) {
                    val end = Modifier.padding(bottom=116.dp)
                    when (tab) {
                        0 -> Home(feed,scrolls[0],mode,editing,{ editing=it },{
                            mode = it
                            app.look.edit().putInt("mode",it).apply()
                        },bounds,::showAgent)
                        1 -> Agents(feed,scrolls[1],bounds,::showAgent)
                        2 -> Processes(feed)
                        3 -> Column(fill.verticalScroll(scrolls[3]).then(end)) { Day(feed.day) }
                        else -> Column(fill.verticalScroll(scrolls[4]).then(end)) {
                            Look { event ->
                                app.simulate(event)
                                mode = if (event=="load") 1 else 0
                                navigate(0)
                                scope.launch { scrolls[0].scrollTo(0) }
                            }
                        }
                    }
                }
                Box(Modifier.align(Alignment.BottomCenter)) { Nav(tab,::navigate) }
                if (demo) T("Demo",11,p.fink,600,Modifier.align(Alignment.TopCenter)
                    .panel(p.field,9).padding(horizontal=8.dp),center=true)
            }
            if (detail!=null) {
                val origin = bounds[selected]?.translate(-root)
                Box(Modifier.fillMaxSize().graphicsLayer {
                    val a = expansion.value
                    clip = true
                    shape = object: Shape {
                        override fun createOutline(size: Size,layoutDirection: LayoutDirection,density: Density): Outline {
                            val b = origin ?: Rect(Offset.Zero,size)
                            val k = 1-a
                            return Outline.Rounded(RoundRect(b.left*k,b.top*k,size.width*a+b.right*k,
                                size.height*a+b.bottom*k,CornerRadius(32*density.density*k)))
                        }
                    }
                }.background(p.bg).pointerInput(Unit) {
                    awaitPointerEventScope { while (true) awaitPointerEvent() }
                }) { Detail(detail,::close) }
            }
        }
    }
}
fun Context.buzz(ms: Long) {
    sys<Vibrator>().vibrate(VibrationEffect.createOneShot(ms,VibrationEffect.DEFAULT_AMPLITUDE))
}

@androidx.annotation.RequiresApi(33)
private fun observeScale(change: (Boolean)->Unit): ()->Unit {
    val listener = ValueAnimator.DurationScaleChangeListener { change(it>0f) }
    ValueAnimator.registerDurationScaleChangeListener(listener)
    return { ValueAnimator.unregisterDurationScaleChangeListener(listener) }
}
