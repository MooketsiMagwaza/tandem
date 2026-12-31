package dev.tandem.app

import android.os.Build
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.pager.*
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
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.fragment.app.FragmentActivity

import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.text.input.*
import androidx.compose.ui.window.DialogProperties

const val TERMINAL = "dev.tandem.app.TERMINAL"
const val FILES = "dev.tandem.app.FILES"
const val AGENT = "dev.tandem.app.AGENT"
class MainActivity : FragmentActivity() {
    private var cancel: CancellationSignal? = null
    val sensors = BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL
    private val notifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (!it) app.say("Notifications disabled")
        app.reconcile()
    }
    /** Shown over everything else. The connection stays while it is hidden, for up to a minute after leaving the app. */
    var terminal by mutableStateOf(false)
    var files by mutableStateOf(false)
    /** Turns to a page, once there are pages. */
    var page: ((Int)->Unit)? = null
    /** The agent a notification asked for, until its page is open. */
    var wanted by mutableStateOf<String?>(null)
    private val picker = registerForActivityResult(ActivityResultContracts.OpenMultipleDocuments()) { app.link.files.pick(it) }
    private val gallery = registerForActivityResult(ActivityResultContracts.PickMultipleVisualMedia(50)) { app.link.files.pick(it) }
    /** Photos picked this way need no permission. */
    fun pickPhotos() = gallery.launch(androidx.activity.result.PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageAndVideo))
    fun pickFiles() {
        runCatching { picker.launch(arrayOf("*/*")) }.onFailure { app.say("No file picker on this phone") }
    }
    private val asking = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        app.revision++
        app.link.refresh(force=true)
    }
    /** Asks for what one feature needs. Android sends anything it will not ask again to its own settings page. */
    fun allow(f: Feature) {
        if (f.listener && !app.listens()) {
            runCatching { startActivity(Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_DETAIL_SETTINGS)
                .putExtra(android.provider.Settings.EXTRA_NOTIFICATION_LISTENER_COMPONENT_NAME,
                    android.content.ComponentName(this,Mirror::class.java).flattenToString())) }
                .onFailure { startActivity(Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS)) }
            return
        }
        val missing = (f.needs+f.extra).filterNot(::granted)
        if (missing.isEmpty()) return
        val before = "tried:${f.key}"
        if (app.prefs.getBoolean(before,false) && f.needs.any { !granted(it) && !shouldShowRequestPermissionRationale(it) }) return appInfo()
        app.toggle(before,true)
        asking.launch(missing.toTypedArray())
    }
    fun appInfo() { startActivity(Intent(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.fromParts("package",packageName,null))) }
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        if (intent.action==TERMINAL) terminal = true
        if (intent.action==FILES) files = true
        if (intent.action==AGENT) wanted = intent.getStringExtra("agent")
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
        if (state==null && intent?.action==TERMINAL) terminal = true
        if (state==null && intent?.action==FILES) files = true
        if (state==null && intent?.action==AGENT) wanted = intent.getStringExtra("agent")

        window.attributes = window.attributes.apply { preferredRefreshRate = 120f }
        setContent {
            val app = this@MainActivity.app
            val prefs = app.look
            var motion by remember { mutableStateOf(ValueAnimator.areAnimatorsEnabled()) }
            DisposableEffect(Unit) {
                val release = if (SDK_INT>=33) observeScale { motion = it } else null
                onDispose { release?.invoke() }
            }
            LaunchedEffect(app.visible,app.demo) {
                while (app.visible && !app.demo) {
                    val before = app.vpn
                    app.vpn = withContext(Dispatchers.IO) { app.readVpn() }
                    if (before!=app.vpn && app.vpn==VpnStatus.TAIL) app.retryNow()
                    delay(5000)
                }
            }
            LaunchedEffect(app.host) {
                if (app.host!=null && app.stay && !app.prefs.contains("asked")) {
                    app.toggle("asked",true)
                    requestAlerts()
                }
            }
            val rev = app.revision
            val block = terminal || app.host!=null && !app.demo && !app.feed.demo && prefs.getBoolean("block",true)
            if (app.host!=null || app.demo || terminal) SideEffect { protect(block) }
            val p = remember(rev,motion,app.visible) {
                val moving = motion && app.visible && ValueAnimator.areAnimatorsEnabled()
                Palette(prefs.getInt("theme",0),prefs.getInt("ground",0),prefs.getInt("shape",0),
                    prefs.getInt("cols",54),if (moving) prefs.getFloat("speed",1f).toDouble() else 0.0,
                    if (moving) maxOf(0.6,prefs.getFloat("speed",1f).toDouble()) else 0.0)
            }
            var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
            LaunchedEffect(app.visible) {
                while (app.visible) {
                    now = System.currentTimeMillis()
                    delay(1000)
                }
            }
            // The system's own light or dark setting says nothing about our background.
            LaunchedEffect(p.ground) {
                val bars = if (p.ground==2) SystemBarStyle.light(0,0) else SystemBarStyle.dark(0)
                enableEdgeToEdge(bars,bars)
                if (SDK_INT>=29) window.isNavigationBarContrastEnforced = false
            }
            CompositionLocalProvider(palette provides p,appState provides app,clock provides now) {
                Box(Modifier.fillMaxSize().background(p.bg).windowInsetsPadding(WindowInsets.safeDrawing)) {
                    if (app.host==null && !app.demo) PairScreen()
                    else if (app.limited) NetworkPanel {}
                    else if (!app.demo && !app.prefs.getBoolean("setup",false)) SetupScreen()
                    else Dashboard()
                    BackHandler(files) { files = false }
                    val rise by animateFloatAsState(if (files) 1f else 0f,tween(p.ms(420),easing=CubicBezierEasing(0.2f,0.9f,0.25f,1f)))
                    if (rise>0f && !app.limited && (app.host!=null || app.demo)) Box(Modifier.fillMaxSize().graphicsLayer { translationY = size.height*(1-rise) }) {
                        FilesScreen { files = false }
                    }
                    val slide by animateFloatAsState(if (terminal) 1f else 0f,tween(p.ms(460),easing=CubicBezierEasing(0.2f,0.9f,0.25f,1f)))
                    BackHandler(terminal) { terminal = false }
                    if (slide>0f && !app.limited && (app.host!=null || app.demo)) Box(Modifier.fillMaxSize().graphicsLayer { translationY = size.height*(1-slide) }) {
                        TerminalScreen { terminal = false }
                    }
                    // On top of everything, so that no page can pass for a real one.
                    if (app.demo || app.feed.demo) T("Demo",11,p.fink,600,Modifier.align(Alignment.TopCenter)
                        .panel(p.field,9).border(1.dp,p.fink,RoundedCornerShape(9.dp)).padding(horizontal=8.dp),center=true)
                    ToastPill(app.notice)
                }
            }
        }
    }
    override fun onStart() {
        super.onStart()
        app.visible = true
        app.terminal.seen(true)
        app.revision++
        if (app.feed.refused) app.retryNow() else app.reconcile()
        app.link.refresh(force=true)
    }
    override fun onStop() {
        app.visible = false
        app.terminal.seen(false)
        app.reconcile()
        super.onStop()
    }
    override fun onDestroy() {
        cancel?.cancel()
        super.onDestroy()
    }
}
@Composable internal fun PairScreen() {
    val app = appState.current
    val p = palette.current
    var host by remember { mutableStateOf("") }
    var code by remember { mutableStateOf("") }
    val owner = requireNotNull(androidx.activity.compose.LocalActivity.current as? MainActivity)
    var scanning by remember { mutableStateOf(false) }
    val camera = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) {
        if (it) scanning=true else app.say("Allow camera access or enter the code.")
    }
    BackHandler(scanning) { scanning=false }
    SideEffect { owner.protect(scanning || code.isNotEmpty() || app.busy) }
    Column(fill.verticalScroll(rememberScrollState()).padding(horizontal=20.dp,vertical=40.dp)) {
        if (scanning && app.visible) {
            PairCamera(onClose={ scanning=false }) { data ->
                scanning=false
                val pair=scan(data)
                if (pair==null) app.say("Invalid Tandem QR code")
                else app.pair(pair.first,pair.second)
            }
        } else Column(fill.panel(p.field,40).padding(22.dp)) {
            Orb(68,"working",p.fink)
            T("Tandem",34,p.fink,600,ls=-0.035f)
            T("Enroll this phone with a QR or code from your PC or server.",16,p.fink)
        }
        Space(12)
        Row(fill,verticalAlignment=Alignment.CenterVertically,horizontalArrangement=Arrangement.spacedBy(8.dp)) {
            T(app.connectionStatus(host).label,14,p.dim,m=Modifier.weight(1f))
            Chip("Open VPN") { app.openVpn() }
        }
        T("Full pairing shares phone stats in the background. Turn it off in Look. Messages only shares notes and links while Tandem is open.",14,p.dim)
        Space(14)
        if (app.busy) T("Pairing…") else {
            if (!scanning) Chip("Scan QR",true) { camera.launch(Manifest.permission.CAMERA) }
            Space(16)
            Field(host,{ host=it },"Tailscale IP or .ts.net name",keys=KeyboardOptions(keyboardType=KeyboardType.Uri,autoCorrectEnabled=false))
            Space(8)
            Field(code,{ owner.protect(scanning || it.isNotEmpty()); code=it },"Pairing code",hide=true,
                keys=KeyboardOptions(keyboardType=KeyboardType.Password,autoCorrectEnabled=false))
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
    val pager = rememberPagerState(initialTab) { 5 }
    val tab = pager.targetPage
    val list = androidx.compose.foundation.lazy.rememberLazyListState()
    var editing by remember { mutableStateOf(false) }
    var gallery by remember { mutableStateOf(false) }
    val scrolls = listOf(rememberScrollState(),rememberScrollState(),rememberScrollState(),rememberScrollState(),rememberScrollState())
    var selected by remember { mutableStateOf<String?>(null) }
    val bounds = remember { mutableMapOf<String,Rect>() }
    var root by remember { mutableStateOf(Offset.Zero) }
    val scope = rememberCoroutineScope()
    val expansion = remember { Animatable(0f) }
    var closing by remember { mutableStateOf(false) }
    fun navigate(i: Int) {
        app.buzz(8)
        scope.launch {
            // Tapping the page you are on takes you back to its top.
            if (i==pager.currentPage && !pager.isScrollInProgress) { if (i==2) list.animateScrollToItem(0) else scrolls[i].animateScrollTo(0) }
            else if (p.speed==0.0) pager.scrollToPage(i)
            else {
                // A far page starts from next door, instead of rushing past everything in between.
                if (abs(i-pager.currentPage)>1) pager.scrollToPage(if (i>pager.currentPage) i-1 else i+1)
                pager.animateScrollToPage(i,animationSpec=tween(320,easing=calm))
            }
        }
    }
    LaunchedEffect(pager.settledPage) {
        app.page = pager.settledPage
        if (pager.settledPage!=0) { editing = false; gallery = false }
    }
    LaunchedEffect(editing) { if (!editing) app.board.done() }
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
    val owner = androidx.activity.compose.LocalActivity.current as? MainActivity
    LaunchedEffect(owner?.wanted,feed.agents!=null) {
        val id = owner?.wanted ?: return@LaunchedEffect
        if (feed.agents?.any { it.str("id")==id }!=true) return@LaunchedEffect
        owner.wanted = null
        pager.scrollToPage(1)
        showAgent(id)
    }
    DisposableEffect(owner) {
        owner?.page = ::navigate
        onDispose { owner?.page = null }
    }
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
    } else androidx.activity.compose.BackHandler(gallery || editing || tab!=0) {
        if (gallery) gallery = false else if (editing) editing = false else navigate(0)
    }
    Column(Modifier.fillMaxSize()) {
        Box(Modifier.fillMaxSize().onGloballyPositioned { root = it.positionInRoot() }) {
            val covered = detail!=null && !closing
            CompositionLocalProvider(palette provides if (covered) p.copy(speed=0.0,orbs=0.0) else p) {
                HorizontalPager(pager,Modifier.fillMaxSize(),userScrollEnabled=!editing && !covered,
                    // A quarter of the way is enough to mean it. It settles without swinging past.
                    flingBehavior=PagerDefaults.flingBehavior(pager,snapAnimationSpec=tween(240,easing=calm),snapPositionalThreshold=0.26f)) { page ->
                    val end = Modifier.padding(bottom=116.dp)
                    Box(Modifier.fillMaxSize()) { when (page) {
                        0 -> Home(feed,scrolls[0],editing,{ editing=it },{ gallery=true },bounds,::showAgent)
                        1 -> Agents(feed,scrolls[1],bounds,::showAgent)
                        2 -> Processes(feed,list)
                        3 -> Column(fill.verticalScroll(scrolls[3]).then(end)) { Day(feed) }
                        else -> Column(fill.verticalScroll(scrolls[4]).then(end)) {
                            Look { event ->
                                app.simulate(event)
                                app.board.set(app.board.layout.show(if (event=="load") 1 else 0))
                                navigate(0)
                                scope.launch { scrolls[0].scrollTo(0) }
                            }
                        }
                    } }
                }
                Box(Modifier.align(Alignment.BottomCenter)) { Nav(tab,{ pager.currentPage+pager.currentPageOffsetFraction },::navigate) }
                val sheet by animateFloatAsState(if (gallery) 1f else 0f,tween(p.ms(380),easing=calm))
                if (sheet>0f) Box(Modifier.fillMaxSize().graphicsLayer { translationY = size.height*(1-sheet) }) { Gallery(feed) { gallery = false } }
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
    if (!app.look.getBoolean("haptics",false)) return
    sys<Vibrator>().vibrate(VibrationEffect.createOneShot(ms,VibrationEffect.DEFAULT_AMPLITUDE))
}

@androidx.annotation.RequiresApi(33)
private fun observeScale(change: (Boolean)->Unit): ()->Unit {
    val listener = ValueAnimator.DurationScaleChangeListener { change(it>0f) }
    ValueAnimator.registerDurationScaleChangeListener(listener)
    return { ValueAnimator.unregisterDurationScaleChangeListener(listener) }
}
