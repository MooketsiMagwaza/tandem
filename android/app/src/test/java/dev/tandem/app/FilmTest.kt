package dev.tandem.app

import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.View
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import org.junit.Assume.assumeTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.shadows.ShadowChoreographer
import java.io.File
import java.time.Duration

/**
 * Films the real app in its demo, for the video in /video. The clock moves 16 ms per picture however long a picture
 * takes to draw, so none is ever dropped. Skipped unless -Pfilm=<folder> is given.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk=[35],qualifiers="en-rUS-w360dp-h780dp-normal-port-xxhdpi")
class FilmTest {
    private val out = System.getProperty("film").orEmpty()
    /** A draft keeps every eighth picture of the whole screen, to see quickly whether the finger lands where it should. */
    private val draft = out.endsWith("draft")

    /** The part of the screen to draw, in dp, and how many pixels each dp becomes. */
    private class Shot(val name: String,val x: Float=0f,val y: Float=0f,val w: Float=360f,val h: Float=780f,val scale: Float=3f)

    private inner class Camera(val view: View,val app: Tandem,val activity: MainActivity) {
        private var down = 0L
        private val counts = mutableMapOf<String,Int>()
        var shots = listOf<Shot>()
        fun frames(n: Int,each: (Int)->Unit={}) = repeat(n) { i ->
            each(i)
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(16))
            for (s in shots) {
                if (draft && (s.name!="phone" || counts.merge("all",1,Int::plus)!!%8!=0)) continue
                val image = Bitmap.createBitmap((s.w*s.scale).toInt(),(s.h*s.scale).toInt(),Bitmap.Config.ARGB_8888)
                val canvas = Canvas(image)
                canvas.scale(s.scale/3,s.scale/3)
                canvas.translate(-s.x*3,-s.y*3)
                view.draw(canvas)
                val dir = File(out,s.name).apply { mkdirs() }
                val k = counts.getOrDefault(s.name,0)
                counts[s.name] = k+1
                File(dir,"%04d.jpg".format(k)).outputStream().use { image.compress(Bitmap.CompressFormat.JPEG,93,it) }
                image.recycle()
            }
            // With nothing to film the views still have to be drawn, because drawing is what moves them on.
            if (shots.isEmpty()) view.draw(Canvas(Bitmap.createBitmap(8,8,Bitmap.Config.ARGB_8888)))
        }
        /** A finger, in dp from the top left of the screen. */
        fun touch(action: Int,x: Float,y: Float) {
            val now = SystemClock.uptimeMillis()
            if (action==MotionEvent.ACTION_DOWN) down = now
            val e = MotionEvent.obtain(down,now,action,x*3,y*3,0)
            view.dispatchTouchEvent(e)
            e.recycle()
        }
        fun down(x: Float,y: Float) = touch(MotionEvent.ACTION_DOWN,x,y)
        fun move(x: Float,y: Float) = touch(MotionEvent.ACTION_MOVE,x,y)
        fun up(x: Float,y: Float) = touch(MotionEvent.ACTION_UP,x,y)
        fun tap(x: Float,y: Float) { down(x,y); frames(4); up(x,y) }
        /** Speeds up and slows down like a hand. */
        fun drag(x0: Float,y0: Float,x1: Float,y1: Float,n: Int) = frames(n) { i ->
            val t = (i+1f)/n
            val k = t*t*(3-2*t)
            move(x0+(x1-x0)*k,y0+(y1-y0)*k)
        }
    }
    private fun film(tab: Int,demo: Demo,first: Feed,scene: Camera.()->Unit) {
        assumeTrue("No -Pfilm folder",out.isNotEmpty())
        ShadowChoreographer.setPaused(true)
        ShadowChoreographer.setFrameDelay(Duration.ofMillis(16))
        val driver = Robolectric.buildActivity(MainActivity::class.java).setup()
        try {
            val activity = driver.get()
            val app = activity.app
            app.tryDemo()
            activity.findViewById<android.view.ViewGroup>(android.R.id.content).removeAllViews()
            val start = System.currentTimeMillis()
            activity.setContent {
                // The colour is read again whenever Look changes it, as in the app.
                val p = remember(app.revision) { Palette(app.look.getInt("theme",0)) }
                CompositionLocalProvider(appState provides app,palette provides p,clock provides start) {
                    Column(Modifier.fillMaxSize().background(p.bg)) {
                        Row(fill.height(34.dp).padding(horizontal=26.dp),Arrangement.SpaceBetween,Alignment.CenterVertically) {
                            T("9:41",14,p.ink,600)
                            T("5G",12,p.ink,600)
                        }
                        Box(Modifier.weight(1f)) { Dashboard(tab) }
                    }
                }
            }
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(32))
            // Only now: starting the activity puts its own demo on screen.
            app.javaClass.getDeclaredField("simulator").apply { isAccessible = true }.set(app,demo)
            app.feed = first
            val view = activity.findViewById<View>(android.R.id.content)
            fun exact(n: Int) = View.MeasureSpec.makeMeasureSpec(n,View.MeasureSpec.EXACTLY)
            view.measure(exact(1080),exact(2340))
            view.layout(0,0,1080,2340)
            Camera(view,app,activity).scene()
        } finally { driver.pause().stop().destroy() }
    }
    /** Notes where each thing happens, and where the finger is, for the camera in /video. */
    private class Notes {
        val marks = mutableListOf<String>()
        val finger = mutableListOf<String>()
    }

    /** The whole visit in one take: waking up, the dots, a widget, the agents, an approval, and Day. */
    @Test fun phone() {
        val demo = Demo(kotlin.random.Random(7))
        film(0,demo,demo.feed.copy(stats=null,agents=null)) {
            val notes = Notes()
            var n = 0
            fun mark(name: String) { notes.marks += "\"$name\":$n" }
            fun roll(count: Int,each: (Int)->Unit={}) = frames(count) { i ->
                each(i)
                n++
            }
            fun hand(x: Float,y: Float) { notes.finger += "[$n,$x,$y]" }
            fun press(x: Float,y: Float) { hand(x,y); down(x,y) }
            fun lift(x: Float,y: Float) { up(x,y); notes.finger += "[$n,null,null]" }
            fun glide(x0: Float,y0: Float,x1: Float,y1: Float,count: Int,bend: Float=0f) = roll(count) { i ->
                val t = (i+1f)/count
                val k = t*t*(3-2*t)
                val y = y0+(y1-y0)*k+bend*kotlin.math.sin(t*6.283f)
                hand(x0+(x1-x0)*k,y)
                move(x0+(x1-x0)*k,y)
            }
            val whole = Shot("phone",scale=4f)
            shots = listOf(whole)
            roll(30)
            mark("wake")
            app.feed = demo.feed
            val hero = Shot("hero",0f,34f,360f,324f,8f)
            roll(50)
            mark("hero")
            shots = listOf(whole,hero)
            roll(20)
            press(60f,190f); roll(20)
            glide(60f,190f,300f,190f,70,34f)
            glide(300f,190f,150f,205f,45)
            lift(150f,205f)
            roll(60)
            mark("tiles")
            shots = listOf(whole,Shot("tiles",0f,200f,360f,360f,6f))
            roll(10)
            press(200f,640f); roll(2)
            glide(200f,640f,200f,420f,30); roll(8); lift(200f,420f)
            roll(16)
            mark("lift")
            press(95f,320f); roll(36)
            glide(95f,320f,272f,326f,40)
            roll(10); lift(272f,326f)
            roll(30)
            // The handle under the tile that was just dropped.
            mark("stretch")
            press(264f,404f); roll(6)
            glide(264f,404f,264f,484f,34)
            roll(8); lift(264f,484f)
            roll(40)
            activity.onBackPressedDispatcher.onBackPressed()
            roll(26)
            mark("swipe")
            shots = listOf(whole)
            press(300f,600f); roll(2)
            glide(300f,600f,60f,596f,15); lift(60f,596f)
            mark("plans")
            shots = listOf(whole,Shot("plans",0f,100f,360f,360f,6f))
            roll(100)
            mark("scroll")
            shots = listOf(whole)
            press(180f,620f); roll(2)
            glide(180f,620f,180f,250f,34); roll(6); lift(180f,250f)
            roll(40)
            mark("list")
            roll(20)
            mark("open")
            press(180f,OPEN); roll(5); lift(180f,OPEN)
            roll(70)
            mark("hold")
            shots = listOf(whole,Shot("approve",0f,34f,360f,640f,5f))
            press(120f,HOLD); roll(60)
            mark("approved")
            app.decide(app.feed.agents!!.first { it.str("id")=="0" }.obj("approval")!!,true)
            lift(120f,HOLD)
            roll(90)
            mark("back")
            shots = listOf(whole)
            press(44f,80f); roll(4); lift(44f,80f)
            roll(36)
            mark("day")
            press(252f,731f); roll(4); lift(252f,731f)
            shots = listOf(whole,Shot("day",0f,100f,360f,560f,5f))
            roll(80)
            for ((x,y) in listOf(265f to 226f,95f to 335f,265f to 335f)) { press(x,y); roll(5); lift(x,y); roll(48) }
            roll(24)
            mark("look")
            press(313f,731f); roll(4); lift(313f,731f)
            shots = listOf(whole)
            roll(56)
            for ((i,at) in SWATCHES.withIndex()) {
                mark("colour$i")
                press(at.first,at.second); roll(5); lift(at.first,at.second); roll(47)
            }
            roll(10)
            mark("home")
            shots = listOf(whole)
            press(46f,731f); roll(4); lift(46f,731f)
            roll(380)
            mark("end")
            File(out,"phone.json").writeText("{\"marks\":{"+notes.marks.joinToString()+"},\"finger\":["+notes.finger.joinToString()+"]}")
        }
    }
    /** What the second phone shows while the two turn. */
    @Test fun second() {
        val demo = Demo(kotlin.random.Random(7))
        film(1,demo,demo.feed) {
            shots = listOf(Shot("second",scale=3f))
            frames(200)
        }
    }
    private companion object {
        /** Cobalt, lime, rose, and back to vermilion. */
        val SWATCHES = listOf(180f to 173f,290f to 173f,68f to 280f,68f to 173f)
        const val OPEN = 190f
        const val HOLD = 520f
    }
}
