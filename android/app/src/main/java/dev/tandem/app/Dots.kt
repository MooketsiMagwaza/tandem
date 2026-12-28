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

/**
 * Thousands of dots a frame, sorted by opacity and size so each group is one draw call.
 * Building a path of circles instead costs several times as much.
 */
class DotBatch {
    private val places = Array(LEVELS*SIZES) { FloatArray(0) }
    private val counts = IntArray(LEVELS*SIZES)
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { style = Paint.Style.STROKE }
    /** 0 round, 1 square, 2 diamond. */
    var shape = 0
    /** All in pixels. */
    fun add(x: Float,y: Float,r: Float,alpha: Float) {
        val level = (alpha*(LEVELS-1)).roundToInt()
        val size = (r/FINE).roundToInt().coerceAtMost(SIZES-1)
        if (level<=0 || size<=0) return
        val i = level*SIZES+size
        val n = counts[i]
        if (n==places[i].size) places[i] = places[i].copyOf(max(64,n*2))
        // Diamonds are squares on a canvas turned by 45 degrees.
        places[i][n] = if (shape==2) (x+y)*HALF else x
        places[i][n+1] = if (shape==2) (y-x)*HALF else y
        counts[i] = n+2
    }
    fun draw(canvas: android.graphics.Canvas,ink: Int) {
        paint.color = ink
        paint.strokeCap = if (shape==0) Paint.Cap.ROUND else Paint.Cap.SQUARE
        val width = FINE*2*(if (shape==0) 1f else if (shape==1) 0.9f else 0.81f)
        if (shape==2) { canvas.save(); canvas.rotate(45f) }
        for (i in counts.indices) if (counts[i]>0) {
            paint.alpha = i/SIZES*255/(LEVELS-1)
            paint.strokeWidth = i%SIZES*width
            canvas.drawPoints(places[i],0,counts[i],paint)
            counts[i] = 0
        }
        if (shape==2) canvas.restore()
    }
    private companion object {
        const val LEVELS = 21
        const val SIZES = 72
        const val FINE = 0.3f
        const val HALF = 0.70710677f
    }
}

/** A view that draws itself again and again, and stops when it is hidden or nothing moves. */
private abstract class Moving(context: Context): View(context) {
    private val power = context.getSystemService(android.os.PowerManager::class.java)
    private var saving = false
    private var checkAt = 0L
    private var last = 0L
    protected var speed = 0.0
    protected var time = 1.0
    protected val density = resources.displayMetrics.density
    init {
        // Android 15 and later give small views a low frame rate unless they ask.
        if (android.os.Build.VERSION.SDK_INT>=35) requestedFrameRate = REQUESTED_FRAME_RATE_CATEGORY_HIGH
    }

    /** Draws one frame and says how soon the next is due: 0 for the next one, null for never. */
    protected abstract fun paint(canvas: android.graphics.Canvas,seconds: Double): Long?
    override fun onWindowVisibilityChanged(visibility: Int) {
        super.onWindowVisibilityChanged(visibility)
        if (visibility==VISIBLE) invalidate()
    }
    override fun onDraw(canvas: android.graphics.Canvas) {
        if (!isShown || !isAttachedToWindow || windowVisibility!=VISIBLE || width==0 || height==0) return
        val now = android.os.SystemClock.uptimeMillis()
        if (now>=checkAt) {
            saving = power?.isPowerSaveMode==true
            checkAt = now+1000
        }
        val seconds = min(0.05,(now-last)*0.001)
        last = now
        if (speed==0.0) time = 1.0 else time += seconds*speed
        val wait = paint(canvas,seconds) ?: return
        if (speed==0.0) return
        val rest = if (saving) max(wait,33) else wait
        if (rest>0) postInvalidateDelayed(rest) else postInvalidateOnAnimation()
    }
}

private class MatrixView(context: Context): Moving(context) {
    private val batch = DotBatch()
    private val fluid = Fluid()
    private val font = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        typeface = Typeface.create(resources.getFont(R.font.inter),800,false)
        textAlign = Paint.Align.CENTER
    }
    private var stamp: Bitmap? = null
    private var pixels = IntArray(0)
    private var grid = FloatArray(0)
    private var morph = FloatArray(0)
    private var cores = DoubleArray(0)
    private var targets = DoubleArray(0)
    private val levels = DoubleArray(6)
    private val goal = DoubleArray(6)
    private val waves = DoubleArray(24) { -100.0 } // x, y and time of the last eight taps
    private var wave = 0
    private var lastWave = -100.0
    private var downX = 0f
    private var downY = 0f
    private var gone = false
    private var hopeful = false
    private var charging = false
    private var mode = 0
    private var cols = 54
    private var rows = 0
    private var ink = 0
    private var faint = 0.34f
    private var text = ""
    private var stamped = ""
    private var snap = true

    fun bind(feed: Feed,selected: Int,p: Palette,coming: Boolean) {
        hopeful = coming
        mode = selected
        cols = p.cols
        speed = p.speed
        batch.shape = p.shape
        ink = p.fink.toArgb()
        faint = if (p.theme==5) 0.36f else 0.34f
        alpha = if (feed.online || feed.stats==null) 1f else 0.5f
        val s = feed.stats
        charging = s.obj("battery").str("state")=="charging"
        for (k in 0..5) goal[k] = s.level(k) ?: Double.NaN
        targets = s.samples("cores").map { (it ?: Double.NaN)/100 }.toDoubleArray()
        if (targets.size!=cores.size) cores = targets.copyOf()
        val value = s.value(mode)
        text = if (value=="—") "" else if (mode==4) value else value+units[mode]
        contentDescription = names[mode]+" "+text.ifEmpty { "not known yet" }
        prepare()
        invalidate()
    }
    override fun performClick(): Boolean {
        super.performClick()
        return true
    }
    override fun onTouchEvent(e: MotionEvent): Boolean {
        if (speed>0) {
            val cell = width.toFloat()/cols
            val i = e.actionIndex
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN,MotionEvent.ACTION_POINTER_DOWN -> {
                    if (i==0) { downX = e.x; downY = e.y; gone = false }
                    fluid.press(e.getPointerId(i),e.getX(i)/cell,e.getY(i)/cell)
                    lastWave = android.os.SystemClock.uptimeMillis()*0.001
                    waves[wave] = e.getX(i)/cell.toDouble()
                    waves[wave+1] = e.getY(i)/cell.toDouble()
                    waves[wave+2] = lastWave
                    wave = (wave+3)%waves.size
                }
                MotionEvent.ACTION_MOVE -> {
                    for (k in 0 until e.pointerCount) fluid.move(e.getPointerId(k),e.getX(k)/cell,e.getY(k)/cell)
                    // Up and down scrolls the page, and sideways turns it. A held press or two fingers belong to the dots.
                    if (e.pointerCount>1 || e.eventTime-e.downTime>260 && !gone)
                        parent?.requestDisallowInterceptTouchEvent(true)
                    else if (hypot(e.x-downX,e.y-downY)>8*density) gone = true
                }
                MotionEvent.ACTION_UP,MotionEvent.ACTION_CANCEL -> fluid.releaseAll()
                MotionEvent.ACTION_POINTER_UP -> fluid.release(e.getPointerId(i))
            }
            invalidate()
        }
        if (e.actionMasked==MotionEvent.ACTION_UP) performClick()
        return true
    }
    override fun onSizeChanged(w: Int,h: Int,oldW: Int,oldH: Int) {
        super.onSizeChanged(w,h,oldW,oldH)
        prepare()
    }
    private fun prepare() {
        if (width==0 || height==0) return
        rows = ceil(height*cols/width.toFloat()-0.01f).toInt()
        if (stamp?.width!=cols || stamp?.height!=rows) {
            stamp = Bitmap.createBitmap(cols,rows,Bitmap.Config.ARGB_8888)
            pixels = IntArray(cols*rows)
            grid = FloatArray(cols*rows)
            morph = FloatArray(cols*rows)
            fluid.stop()
            fluid.size(cols,rows)
            stamped = ""
            snap = true
        }
        if (text==stamped) return
        stamped = text
        val bitmap = requireNotNull(stamp)
        bitmap.eraseColor(0)
        font.textSize = rows*0.6f
        if (text.isNotEmpty()) {
            font.textSize = min(font.textSize,font.textSize*cols*0.86f/font.measureText(text))
            android.graphics.Canvas(bitmap).drawText(text,cols*0.5f,rows*0.51f-(font.ascent()+font.descent())*0.5f,font)
        }
        bitmap.getPixels(pixels,0,cols,0,0,cols,rows)
    }
    override fun paint(canvas: android.graphics.Canvas,seconds: Double): Long? {
        if (rows==0) return null
        val now = android.os.SystemClock.uptimeMillis()*0.001
        val still = speed==0.0
        val jump = still || snap
        snap = false
        for (k in 0..5) levels[k] = if (jump || levels[k].isNaN() || goal[k].isNaN()) goal[k]
            else levels[k]+(goal[k]-levels[k])*ease(0.06,seconds)
        for (k in cores.indices) cores[k] = if (still || cores[k].isNaN()) targets[k] else cores[k]+(targets[k]-cores[k])*ease(0.09,seconds)
        val mix = (if (jump) 1.0 else ease(0.13,seconds)).toFloat()
        if (still) fluid.stop() else fluid.advance(seconds.toFloat())
        val flow = fluid.awake
        val rippling = !still && now-lastWave<1.6
        val life = if (still) 0f else min(1f,speed.toFloat())
        val s = width.toFloat()/cols
        val t = time
        var i = 0
        for (j in 0 until rows) {
            // At rest: a slow current, under half a dot wide. Split by row and column so it costs nothing.
            val swayX = life*0.26f*sin(t*0.7+j*0.24).toFloat()
            val liftY = life*0.12f*sin(t*0.43-j*0.17).toFloat()
            for (c in 0 until cols) {
                // Nothing to draw yet: a light passes over the empty field while there is hope of a reading.
                var v = if (levels[mode].isNaN()) (if (hopeful && !still) 0.22+0.6*exp(-((c+j*0.5)/(cols+rows*0.5)-((t*0.42)%1.5-0.25)).pow(2)*70) else 0.22)
                    else field(mode,(c+0.5)/cols,(j+0.5)/rows,t,rows,levels[mode],charging,cores)
                var x = c+0.5f+swayX
                var y = j+0.5f+liftY+life*0.24f*sin(t*0.55+c*0.2).toFloat()
                var swell = 1f
                if (flow) {
                    fluid.at(c+0.5f,j+0.5f)
                    val a = fluid.shiftX*life*GIVE
                    val b = fluid.shiftY*life*GIVE
                    x += a
                    y += b
                    swell += min(0.32f,hypot(a,b)*0.11f)
                }
                if (rippling) for (q in waves.indices step 3) {
                    val age = now-waves[q+2]
                    if (age>=1.6) continue
                    val dx = c+0.5-waves[q]
                    val dy = j+0.5-waves[q+1]
                    val d = hypot(dx,dy)+0.01
                    val front = (d-age*27)/3.2
                    val e = exp(-front*front)*(1-age/1.6)
                    if (e<0.01) continue
                    v += 0.8*e
                    x += (dx/d*e*0.5).toFloat()*life
                    y += (dy/d*e*0.5).toFloat()*life
                }
                val m = (pixels[i] ushr 24)/255f
                val next = v.coerceIn(0.0,1.25).toFloat()
                grid[i] += (next-grid[i])*mix
                morph[i] += (m-morph[i])*mix
                val a = morph[i]
                if (a>0.12f) batch.add(x*s,y*s,s*0.5f*(0.35f+0.68f*a)*swell,1f)
                else batch.add(x*s,y*s,s*0.39f*grid[i]*swell,faint)
                i++
            }
        }
        batch.draw(canvas,ink)
        // Every refresh: a timer in between misses some and makes slow movement look uneven.
        return 0
    }
}
/** How far the dots go along with a finger. More than this and the number under it cannot be read. */
private const val GIVE = 0.4f
/** [k] per frame at 60 frames a second, whatever the display runs at. */
private fun ease(k: Double,seconds: Double) = 1-(1-k).pow(seconds*60)

@Composable fun Matrix(feed: Feed,mode: Int,p: Palette,coming: Boolean=true) {
    AndroidView(factory={ MatrixView(it) },modifier=Modifier.fillMaxSize(),update={ it.bind(feed,mode,p,coming) })
}

/** Draws one moment of an orb. [width] is in pixels. */
class OrbPainter {
    private val batch = DotBatch()
    private val frame = OrbFrame()
    private val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply { strokeCap = Paint.Cap.ROUND }

    fun draw(canvas: android.graphics.Canvas,orb: String,width: Float,density: Float,ink: Int,time: Double,strength: Float=1f) {
        if (orb=="done") {
            val u = width/84f
            for (j in -5..5) for (i in -5..5) {
                val x = i/5f
                val y = j/5f
                if (x*x+y*y>1.08f) continue
                val on = abs(y-x-0.6f)<0.05f && x < -0.1f && x > -0.7f || abs(y+x-0.2f)<0.05f && x > -0.3f && x<0.7f
                batch.add(width/2f+x*width*0.36f,width/2f+y*width*0.36f,(if (on) 2.9f else 0.95f)*u,strength)
            }
            return batch.draw(canvas,ink)
        }
        val failed = orb=="failed"
        val size = if (width<40*density) 20 else if (width<130*density) 64 else 120
        val k = width/size.toFloat()
        val dim = if (failed) strength*0.4f else strength
        orbFrame(if (failed) "working" else orb,size,if (failed) 0.6 else time,frame)
        pen.color = ink
        for (i in 0 until frame.edges) {
            val at = i*6
            val l = frame.lines
            pen.alpha = (dim*l[at+4]*255).roundToInt().coerceIn(0,255)
            pen.strokeWidth = l[at+5]*k
            canvas.drawLine(l[at]*k,l[at+1]*k,l[at+2]*k,l[at+3]*k,pen)
        }
        for (i in 0 until frame.count) {
            val d = frame.dots
            batch.add(d[i*4]*k,d[i*4+1]*k,d[i*4+2]*k*1.2f,d[i*4+3]*dim)
        }
        batch.draw(canvas,ink)
    }
}

/** Draws an orb in the ink colour of its card, and blends into the next one when the agent does something else. */
private class OrbView(context: Context): Moving(context) {
    private val painter = OrbPainter()
    private var name = ""
    private var before: String? = null
    private var since = 0L
    private var ink = 0

    fun bind(orb: String,color: Int,p: Palette) {
        if (name==orb && ink==color && speed==p.orbs) return
        if (name!=orb) {
            before = name.ifEmpty { null }
            name = orb
            since = android.os.SystemClock.uptimeMillis()
        }
        ink = color
        speed = p.orbs
        invalidate()
    }
    override fun paint(canvas: android.graphics.Canvas,seconds: Double): Long? {
        fun one(orb: String,strength: Float) = painter.draw(canvas,orb,width.toFloat(),density,ink,if (speed==0.0) 0.6 else time,strength)
        if (speed==0.0) one(name,1f)
        else {
            val age = android.os.SystemClock.uptimeMillis()-since
            // Finishing shows the shaping orb for a moment before the check settles.
            val shaping = name=="done" && before!=null && age<1500
            val now = if (shaping) "shaping" else name
            val then = if (name=="done" && !shaping && before!=null) "shaping" else before
            val k = ((if (name=="done" && before!=null && !shaping) age-1500 else age)/300f).coerceIn(0f,1f)
            if (k<1 && then!=null) one(then,1-k)
            one(now,if (then==null) 1f else k)
            if (age>2000 && (name=="done" || name=="failed")) return null
        }
        return 0
    }
}
/** [orb] is one of [orbNames], `done` or `failed`. */
@Composable fun Orb(w: Int,orb: String,color: Ink) {
    val p = palette.current
    AndroidView(factory={ OrbView(it) },modifier=Modifier.size(w.dp),update={ it.bind(orb,color.toArgb(),p) })
}
@Composable fun Spark(samples: List<Double?>,ink: Ink,rows: Int=4) {
    val dots = remember { Dots() }
    val shape = palette.current.shape
    Canvas(Modifier.fillMaxWidth().height((rows*7.3f+0.8f).dp)) {
        val n = floor(size.width/density/7).toInt()
        val off = max(0,n-samples.size)
        dots.shape = shape
        for (c in 0 until n) {
            val v = samples.getOrNull(c-off+max(0,samples.size-n)) ?: continue
            for (j in 0 until rows) {
                val on = v*rows>j+0.35 || j==0
                dots.point(if (on) dots.high else dots.low,c*7+3.5,rows*7.3-3.2-j*7.3,if (on) 2.5 else 1.0)
            }
        }
        val canvas = drawContext.canvas.nativeCanvas
        canvas.save()
        canvas.scale(density,density)
        dots.flush(canvas,ink.toArgb(),0.4,true)
        canvas.restore()
    }
}
