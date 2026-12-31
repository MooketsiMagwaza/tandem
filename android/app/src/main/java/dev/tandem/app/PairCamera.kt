package dev.tandem.app

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.CameraPreview
import com.journeyapps.barcodescanner.DefaultDecoderFactory

/** The camera belongs to the enrollment page. Disposing this box releases it. */
@Composable internal fun PairCamera(onClose: () -> Unit, onScan: (String) -> Unit) {
    val context = LocalContext.current
    val app = appState.current
    val p = palette.current
    val camera = remember(context) {
        BarcodeView(context).apply {
            setUseTextureView(true)
            marginFraction = 0.08
            decoderFactory = DefaultDecoderFactory(listOf(BarcodeFormat.QR_CODE))
        }
    }
    Column(fill.panel(p.card,32).padding(16.dp),horizontalAlignment=Alignment.CenterHorizontally) {
        Row(fill,verticalAlignment=Alignment.CenterVertically) {
            T("Scan QR",21,p.ink,600,Modifier.weight(1f))
            Chip("Close",false,onClose)
        }
        Space(12)
        Box(Modifier.widthIn(max=288.dp).fillMaxWidth().aspectRatio(1f).panel(Color.Black,22)
            .semantics { contentDescription="Camera preview for a Tandem pairing code" }) {
            AndroidView(factory={ camera },modifier=Modifier.fillMaxSize().clip(RoundedCornerShape(22.dp)))
            Canvas(Modifier.fillMaxSize()) {
                val edge = size.width * .08f
                val width = 3.dp.toPx()
                for (x in listOf(1,-1)) for (y in listOf(1,-1)) {
                    val start = Offset(if (x==1) edge else size.width-edge,if (y==1) edge else size.height-edge)
                    drawLine(Color.White,start,start+Offset(20.dp.toPx()*x,0f),width,StrokeCap.Round)
                    drawLine(Color.White,start,start+Offset(0f,20.dp.toPx()*y),width,StrokeCap.Round)
                }
            }
        }
        Space(12)
        T("Fit the code from your PC or server inside the corners.",14,p.dim,center=true)
    }
    DisposableEffect(camera) {
        var active = true
        fun fail() {
            if (!active) return
            active=false
            onClose()
            app.say("Camera unavailable. Enter the pairing code.")
        }
        camera.addStateListener(object : CameraPreview.StateListener {
            override fun previewSized() {}
            override fun previewStarted() {}
            override fun previewStopped() {}
            override fun cameraClosed() {}
            override fun cameraError(error: Exception) = fail()
        })
        camera.decodeSingle { result ->
            if (active) {
                active=false
                camera.pause()
                onScan(result.text.orEmpty())
            }
        }
        try { camera.resume() } catch (_: RuntimeException) { fail() }
        onDispose {
            active=false
            camera.stopDecoding()
            camera.pause()
        }
    }
}
