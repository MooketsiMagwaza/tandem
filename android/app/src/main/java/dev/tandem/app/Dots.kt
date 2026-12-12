package dev.tandem.app

import android.content.Context
import android.graphics.*
import android.view.*
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color as Ink
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import kotlin.math.*

class Dots {
    val high = Path()
    val low = Path()
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    var shape = 0
    fun point(path: Path,x: Double,y: Double,r: Double) {
        if (r<0.25) return
        when (shape) {
            1 -> path.addRect((x-r*0.9).toFloat(),(y-r*0.9).toFloat(),(x+r*0.9).toFloat(),(y+r*0.9).toFloat(),Path.Direction.CW)
            2 -> {
                path.moveTo(x.toFloat(),(y-r*1.15).toFloat())
                path.lineTo((x+r*1.15).toFloat(),y.toFloat())
                path.lineTo(x.toFloat(),(y+r*1.15).toFloat())
                path.lineTo((x-r*1.15).toFloat(),y.toFloat())
                path.close()
            }
            else -> path.addCircle(x.toFloat(),y.toFloat(),r.toFloat(),Path.Direction.CW)
        }
    }
    fun flush(canvas: android.graphics.Canvas, ink: Int, alpha: Double, highFirst: Boolean=false) {
        paint.color = ink
        if (highFirst) canvas.drawPath(high,paint)
        paint.alpha = (alpha*255).roundToInt()
        canvas.drawPath(low,paint)
        paint.alpha = 255
        if (!highFirst) canvas.drawPath(high,paint)
        low.rewind()
        high.rewind()
    }
}

private class MatrixView(context: Context): View(context) {
    private val dots = Dots()
    private val font = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create(resources.getFont(R.font.inter),800,false)
        textAlign = Paint.Align.CENTER
    }
    private lateinit var stampCanvas: android.graphics.Canvas
    private var stamp: Bitmap? = null
    private var pixels = IntArray(0)
    private var grid = FloatArray(0)
    private var morph = FloatArray(0)
    private var cores = DoubleArray(0)
    private var targets = DoubleArray(0)
    private val levels = DoubleArray(6)
    private val goal = DoubleArray(6)
    private val ripples = DoubleArray(21) { -100.0 }
    private var index = 0
    private var lastTouch = -1.0
    private var last = 0L
    private var time = 0.0
    private var charging = false
    private var mode = 0
    private var cols = 54
    private var ink = 0
    private var ember = false
    private var speed = 0.0
    private var txt = ""
    private var previous = ""
    private var snap = true
    private val power = context.getSystemService(android.os.PowerManager::class.java)
    private var saving = false
    private var nextPowerCheck = 0L
    private var cacheShape = -1
    private var cachedStep = 0.0
    private var freshRows = false
    private var radii = FloatArray(0)
    private var layers = emptyArray<Dots>()

    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
    fun bind(feed: Feed, selected: Int, p: Palette) {
        mode = selected
        cols = p.cols
        speed = p.speed
        dots.shape = p.shape
        ink = p.fink.toArgb()
        ember = p.theme==5
        alpha = if (feed.online) 1f else 0.38f
        val s = feed.stats
        charging = s.obj("battery").str("state")=="charging"
        for (k in 0..5) goal[k] = s.level(k) ?: Double.NaN
        targets = s.samples("cores").map { (it ?: Double.NaN)/100 }.toDoubleArray()
        if (targets.size!=cores.size) cores = targets.copyOf()
        val value = s.value(mode)
        txt = if (mode==4 || value=="—") value else value+units[mode]
        contentDescription = names[mode]+" "+txt
        prepare()
        invalidate()
    }
    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (speed>0 && (e.actionMasked==MotionEvent.ACTION_DOWN || e.actionMasked==MotionEvent.ACTION_MOVE)) {
            val now = android.os.SystemClock.uptimeMillis()*0.001
            if (now-lastTouch>=0.09) {
                ripples[index] = e.x/resources.displayMetrics.density.toDouble()
                ripples[index+1] = e.y/resources.displayMetrics.density.toDouble()
                ripples[index+2] = now
                lastTouch = now
                index = (index+3)%21
            }
        }
        if (e.actionMasked==MotionEvent.ACTION_UP) performClick()
        return true
    }
    private fun mask(rows: Int) {
        if (stamp?.width!=cols || stamp?.height!=rows) {
            stamp = Bitmap.createBitmap(cols,rows,Bitmap.Config.ARGB_8888)
            pixels = IntArray(cols*rows)
            stampCanvas = android.graphics.Canvas(requireNotNull(stamp))
            grid = FloatArray(cols*rows)
            morph = FloatArray(cols*rows)
            previous = ""
            snap = true
        }
        if (txt==previous) return
        previous = txt
        val bitmap = requireNotNull(stamp)
        bitmap.eraseColor(0)
        font.textSize = rows*0.6f
        font.textSize = min(font.textSize,font.textSize*cols*0.86f/font.measureText(txt))
        stampCanvas.drawText(txt,cols*0.5f,rows*0.51f-(font.ascent()+font.descent())*0.5f,font)
        bitmap.getPixels(pixels,0,cols,0,0,cols,rows)
    }
    override fun onSizeChanged(w: Int,h: Int,oldW: Int,oldH: Int) {
        super.onSizeChanged(w,h,oldW,oldH)
        prepare()
    }
    private fun prepare() {
        if (width==0 || height==0) return
        val density = resources.displayMetrics.density
        val s = width.toDouble()/density/cols
        val rows = ceil(height/density/s).toInt()
        mask(rows)
        // Retain geometry by row. A moving wave need not rebuild the settled
        // text and empty space above it, or tessellate a single enormous path.
        val rebuild = cachedStep!=s || cacheShape!=dots.shape || layers.size!=rows || radii.size!=grid.size
        if (rebuild) {
            freshRows = true
            layers = Array(rows) { Dots().apply { shape=dots.shape } }
            radii = FloatArray(grid.size)
            cachedStep = s
            cacheShape = dots.shape
        }
    }
    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        if (visibility==VISIBLE) invalidate()
    }
    override fun onDraw(canvas: android.graphics.Canvas) {
        if (!isShown || !isAttachedToWindow || windowVisibility!=VISIBLE || width==0 || height==0) return
        val density = resources.displayMetrics.density
        val s = cachedStep
        val rows = layers.size
        if (rows==0) return
        val ms = android.os.SystemClock.uptimeMillis()
        if (ms>=nextPowerCheck) {
            saving = power?.isPowerSaveMode==true
            nextPowerCheck = ms+1000
        }
        val now = ms*0.001
        val still = speed==0.0
        if (still) time = 1.0 else time += min(0.05,(ms-last)*0.001)*speed
        last = ms
        for (k in 0..5) levels[k] = if (still || snap || levels[k].isNaN() || goal[k].isNaN()) goal[k]
            else levels[k]+(goal[k]-levels[k])*0.06
        for (k in cores.indices) cores[k] = if (still || cores[k].isNaN()) targets[k] else cores[k]+(targets[k]-cores[k])*0.09
        val mix = if (still || snap) 1.0 else 0.13
        snap = false
        canvas.save()
        canvas.scale(density,density)
        val alphaByte = ((if (ember) 0.36 else 0.34)*255).roundToInt()
        val paint = dots.paint
        var i = 0
        var settling = false
        for (j in 0 until rows) {
            val row = layers[j]
            var changed = freshRows
            val y = (j+0.5)/rows
            for (c in 0 until cols) {
                val x = (c+0.5)/cols
                var v = if (levels[mode].isNaN() && mode!=1) 0.1 else field(mode,x,y,time,rows,levels[mode],charging,cores)
                if (!still && now-lastTouch<1.6) {
                    var q = 0
                    while (q<21) {
                        val a = now-ripples[q+2]
                        if (a<1.6) {
                            val d = hypot(c*s-ripples[q],j*s-ripples[q+1])
                            v += 1.1*exp(-abs(d-a*260)*0.05)*(1-a/1.6)
                        }
                        q += 3
                    }
                }
                val m = (pixels[i] ushr 24)/255.0
                grid[i] += ((v.coerceIn(0.0,1.25)-grid[i])*mix).toFloat()
                morph[i] += ((m-morph[i])*mix).toFloat()
                val a = morph[i]
                // The sign selects the opaque layer. Subpixel deltas below 0.01 dp
                // stay in the simulation and accumulate before updating the path.
                val r = if (a>0.12) s*0.5*(0.35+0.68*a) else -s*0.5*0.78*grid[i]
                if (abs(r-radii[i])>=0.01) {
                    changed = true
                    radii[i] = r.toFloat()
                }
                if (abs(m-a)>0.001 || abs(v-grid[i])>0.001) settling = true
                i++
            }
            if (changed) {
                row.low.rewind()
                row.high.rewind()
                for (c in 0 until cols) {
                    val radius = radii[j*cols+c].toDouble()
                    row.point(if (radius>0) row.high else row.low,(c+0.5)*s,(j+0.5)*s,abs(radius))
                }
            }
            paint.color = ink
            if (!row.high.isEmpty) canvas.drawPath(row.high,paint)
            paint.alpha = alphaByte
            if (!row.low.isEmpty) canvas.drawPath(row.low,paint)
        }
        canvas.restore()
        freshRows = false
        val waves = mode==3 || mode==4 || mode==2 || mode==0 && charging
        if (!still && (waves || settling || now-lastTouch<1.6)) {
            if (saving) postInvalidateDelayed(33) else postInvalidateOnAnimation()
        }
    }
}
@Composable fun Matrix(feed: Feed,mode: Int,p: Palette) {
    AndroidView(factory={ MatrixView(it) },modifier=Modifier.fillMaxSize(),update={ it.bind(feed,mode,p) })
}
private fun sphere(n: Int) = Array(n) { i ->
    val ga = PI*(3-sqrt(5.0))
    val y = 1-2*(i+0.5)/n
    val r = sqrt(1-y*y)
    doubleArrayOf(cos(i*ga)*r,y,sin(i*ga)*r)
}
private val large = sphere(210)
private val small = sphere(100)
fun Dots.orb(w: Double,state: String?,t: Double) {
    val c = w/2
    val b = w*0.36
    val u = w/84
    if (state=="done") {
        for (j in 0..10) for (i in 0..10) {
            val x = (i-5)/5.0
            val y = (j-5)/5.0
            if (x*x+y*y>1.08) continue
            val on = abs(y-x-0.6)<0.05 && x<-0.1 && x>-0.7 || abs(y+x-0.2)<0.05 && x>-0.3 && x<0.7
            point(high,c+x*b,c+y*b,(if (on) 2.9 else 0.95)*u)
        }
        return
    }
    val sp = when (state) { "work" -> 0.9; "needs" -> 0.35; else -> 0.12 }
    val ca = cos(t*sp)
    val sa = sin(t*sp)
    val set = if (w<60) small else large
    for (i in set.indices) {
        val (x,y,z) = set[i]
        val k = when (state) {
            "work" -> 1+0.16*sin(y*6+t*4+x*3)
            "needs" -> {
                val d = (y+1)/2-(t*0.8)%1
                1+0.17*exp(-d*d*30)+0.05*sin(t*5)
            }
            "idle" -> 0.86+0.04*sin(t*1.2)
            else -> 1.0
        }
        val front = z*ca-x*sa
        point(if (front>0) high else low,c+(x*ca+z*sa)*b*k,c+y*b*k,
            (0.55+1.75*(front+1)/2)*u*(if (state=="idle") 0.75 else 1.0)*(if (w<60) 1.35 else 1.0))
    }
}
// Keep the clock in the View. No snapshot writes or coroutine continuations per frame.
private class OrbView(context: Context): View(context) {
    private val dots = Dots()
    private val power = context.getSystemService(android.os.PowerManager::class.java)
    private var state: String? = null
    private var ink = 0
    private var speed = 0.0
    private var last = 0L
    private var nextCheck = 0L
    private var saving = false
    private var time = 1.0

    fun bind(status: String?,color: Int,p: Palette) {
        if (state==status && ink==color && speed==p.speed && dots.shape==p.shape) return
        state = status
        ink = color
        speed = p.speed
        dots.shape = p.shape
        invalidate()
    }

    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        if (visibility==VISIBLE) invalidate()
    }

    override fun onDraw(canvas: android.graphics.Canvas) {
        if (!isShown || windowVisibility!=VISIBLE || !isAttachedToWindow) return
        val now = android.os.SystemClock.uptimeMillis()
        if (now>=nextCheck) {
            saving = power?.isPowerSaveMode==true
            nextCheck = now+1000
        }
        if (speed==0.0) time = 1.0 else time += min(0.05,(now-last)*0.001)*speed
        last = now
        val density = resources.displayMetrics.density
        canvas.save()
        canvas.scale(density,density)
        dots.orb(width.toDouble()/density,state,time)
        dots.flush(canvas,ink,0.35,true)
        canvas.restore()
        if (speed>0 && state!="done") {
            if (saving) postInvalidateDelayed(33) else postInvalidateOnAnimation()
        }
    }
}

@Composable fun Orb(w: Int,state: String?,color: Ink) {
    val p = palette.current
    AndroidView(factory={ OrbView(it) },modifier=Modifier.size(w.dp),update={ it.bind(state,color.toArgb(),p) })
}
@Composable fun Spark(samples: List<Double?>,ink: Ink) {
    val dots = remember { Dots() }
    val shape = palette.current.shape
    Canvas(Modifier.fillMaxWidth().height(30.dp)) {
        val n = floor(size.width/density/7).toInt()
        val off = max(0,n-samples.size)
        dots.shape = shape
        for (c in 0 until n) {
            val v = samples.getOrNull(c-off+max(0,samples.size-n)) ?: continue
            for (j in 0..3) {
                val on = v*4>j+0.35 || j==0
                dots.point(if (on) dots.high else dots.low,c*7+3.5,26-j*7.3,if (on) 2.5 else 1.0)
            }
        }
        val canvas = drawContext.canvas.nativeCanvas
        canvas.save()
        canvas.scale(density,density)
        dots.flush(canvas,ink.toArgb(),0.4,true)
        canvas.restore()
    }
}
