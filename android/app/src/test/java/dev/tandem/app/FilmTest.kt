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
import org.junit.Assert.assertEquals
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
                if (draft && (s.name in listOf("hero","tiles","plans","approve","day") && s.scale>4 || counts.merge("all",1,Int::plus)!!%8!=0)) continue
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
    private fun film(tab: Int,demo: Demo,first: Feed,home: String?=null,content: (@Composable (Tandem)->Unit)?=null,scene: Camera.()->Unit) {
        assumeTrue("No -Pfilm folder",home!=null || out.isNotEmpty())
        ShadowChoreographer.setPaused(true)
        ShadowChoreographer.setFrameDelay(Duration.ofMillis(16))
        val driver = Robolectric.buildActivity(MainActivity::class.java).setup()
        try {
            val activity = driver.get()
            val app = activity.app
            app.tryDemo()
            if (home!=null) app.look.edit().putString("home",home).commit()
            activity.findViewById<android.view.ViewGroup>(android.R.id.content).removeAllViews()
            val start = System.currentTimeMillis()
            activity.setContent {
                // The colour is read again whenever Look changes it, as in the app.
                val p = remember(app.revision) { Palette(app.look.getInt("theme",0),app.look.getInt("ground",0)) }
                CompositionLocalProvider(appState provides app,palette provides p,clock provides start) {
                    Column(Modifier.fillMaxSize().background(p.bg)) {
                        Row(fill.height(34.dp).padding(horizontal=26.dp),Arrangement.SpaceBetween,Alignment.CenterVertically) {
                            T("9:41",14,p.ink,600)
                            T("5G",12,p.ink,600)
                        }
                        Box(Modifier.weight(1f)) { if (content!=null) content(app) else Dashboard(tab) }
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

    /** Not a film: moving, resizing and adding widgets with a finger, as somebody would. */
    @Test fun widgetsByTouch() {
        val demo = Demo(kotlin.random.Random(7),1735689600000L)
        film(0,demo,demo.feed.copy(agents=emptyList()),"0|1:0,0,2,2,0;2:2,0,2,2,0;7:0,2,4,2,0") {
            fun spot(id: Int) = app.board.layout.tiles.first { it.id==id }
            fun picture(name: String) {
                val image = Bitmap.createBitmap(1080,2340,Bitmap.Config.ARGB_8888)
                view.draw(Canvas(image))
                File("build/screens").mkdirs()
                File("build/screens/$name.png").outputStream().use { image.compress(Bitmap.CompressFormat.PNG,100,it) }
            }
            val top = 34f+324+10
            frames(10)
            tap(314f,74f); frames(20)
            // The sample stops here, so nothing moves the widgets but the finger.
            app.javaClass.getDeclaredField("simulator").apply { isAccessible = true }.set(app,null)
            app.feed = app.feed.copy(agents=emptyList())
            frames(10)
            // Never selected first: a short hold picks the tile up, and the two change places.
            down(100f,top+70); frames(2)
            // Compose times a hold by the real clock, not by the one the test moves.
            Thread.sleep(200); frames(4)
            drag(100f,top+70,270f,top+72,20); frames(4); up(270f,top+72); frames(40)
            assertEquals(2 to 0,spot(1).x to spot(2).x)
            picture("widgets-moved")
            // It stands at the right edge, so the corner to pull is the left one.
            val x = 16+2*84.5f+18
            val y = top+148-18
            down(x,y); frames(3); drag(x,y,x-140,y+4,20); up(x-140,y+4); frames(40)
            assertEquals(4 to 2,spot(1).w to spot(1).h)
            // Added from the gallery: selected, and in view.
            app.board.set(app.board.layout.add(5))
            app.board.added = 5
            frames(60)
            assertEquals(-1,app.board.added)
            picture("widgets-added")
            // A quick swipe scrolls the page and leaves the tiles alone.
            val before = app.board.layout
            down(100f,200f); frames(1); drag(100f,200f,100f,100f,6); up(100f,100f); frames(40)
            assertEquals(before,app.board.layout)
        }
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
            // The corner of the tile that was just dropped.
            mark("stretch")
            press(203f,386f); roll(6)
            glide(203f,386f,203f,466f,34)
            roll(8); lift(203f,466f)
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
    /** Home, taken apart and put together another way. It starts on the very picture [phone] waits on, so one can follow the other. */
    @Test fun tiles() {
        val demo = Demo(kotlin.random.Random(7))
        film(0,demo,demo.feed.copy(stats=null,agents=null)) {
            val notes = Notes()
            var n = 0
            fun mark(name: String) { notes.marks += "\"$name\":$n" }
            fun roll(count: Int) = frames(count) { n++ }
            fun hand(x: Float,y: Float) { notes.finger += "[$n,$x,$y]" }
            fun press(x: Float,y: Float) { hand(x,y); down(x,y) }
            fun lift(x: Float,y: Float) { up(x,y); notes.finger += "[$n,null,null]" }
            fun glide(x0: Float,y0: Float,x1: Float,y1: Float,count: Int) = frames(count) { i ->
                val t = (i+1f)/count
                val k = t*t*(3-2*t)
                hand(x0+(x1-x0)*k,y0+(y1-y0)*k)
                move(x0+(x1-x0)*k,y0+(y1-y0)*k)
                n++
            }
            frames(30)
            app.feed = demo.feed
            frames(50)
            shots = listOf(Shot("home",scale=if (draft) 1.5f else 4f))
            mark("start"); roll(8)
            press(200f,640f); roll(2); glide(200f,640f,200f,420f,30); roll(8); lift(200f,420f)
            roll(16)
            // The two on top change places.
            mark("swap")
            // A build begins, so there is something to see in the graph.
            demo.event("load")
            press(95f,320f); roll(36); glide(95f,320f,272f,326f,30); roll(5); lift(272f,326f)
            roll(16)
            mark("stretch")
            press(203f,386f); roll(4); glide(203f,386f,203f,466f,24); roll(4); lift(203f,466f)
            roll(12)
            mark("graph")
            press(206f,612f); roll(4); lift(206f,612f)
            roll(26)
            // The music goes up to the top, and everything makes room.
            mark("pull")
            press(250f,510f); roll(36); glide(250f,510f,250f,270f,40); roll(6); lift(250f,270f)
            roll(22)
            mark("done")
            activity.onBackPressedDispatcher.onBackPressed()
            roll(50)
            mark("end")
            if (!draft) File(out,"home.json").writeText("{\"marks\":{"+notes.marks.joinToString()+"},\"finger\":["+notes.finger.joinToString()+"]}")
        }
    }

    /** One phone of the wall: whose it is shows in its colour, its layout and what its laptop is doing. */
    private class Look(val name: String,val tab: Int,val theme: Int,val ground: Int,val layout: String,val battery: Int,val charging: Boolean,
                       val cpu: Double,val memory: Double,val temp: Double,val song: Pair<String,String>,val jobs: List<String>,val asks: Boolean=false)
    @Test fun wall() {
        val web = listOf("Resize the images","Fix the checkout","Translate the menu","Update the icons","Try dark mode")
        val game = listOf("Tune the jump","Bake the lighting","Fix the save file","Shrink the textures","Write the credits")
        val data = listOf("Clean the survey","Plot the results","Merge two tables","Check the outliers","Draft the summary")
        val home = listOf("Sort the photos","Back up the notes","Rename the scans","Plan the garden","Price the parts")
        val all = listOf(
            Look("cobalt",0,1,1,"0|3:0,0,4,3,1;2:0,3,2,2,2;1:2,3,2,2,2;6:0,5,4,2;7:0,7,4,2",64,false,38.0,9.4,61.0,"Paper boats" to "Lune",web),
            Look("lime",0,2,0,"1|6:0,0,4,2;0:0,2,2,3,3;3:2,2,2,1;4:2,3,2,2,0;2:0,5,4,2,1",41,true,72.0,11.2,78.0,"Night bus" to "Ivo Marsh",game),
            Look("rose",0,3,2,"2|0:0,0,2,2,2;1:2,0,2,2,0;7:0,2,4,2;6:0,4,2,2;8:2,4,2,2;3:0,6,4,2,1",96,true,12.0,6.1,43.0,"Slow static" to "Wren",data),
            Look("bone",0,4,0,"0|1:0,0,2,4,1;2:2,0,2,2,3;3:2,2,2,2,2;6:0,4,4,2;5:0,6,4,2,0",23,false,19.0,8.2,49.0,"Low tide" to "Ada North",home),
            Look("ember",0,5,1,"3|7:0,0,4,2;1:0,2,4,3,1;0:0,5,2,2,2;2:2,5,2,2,2",78,true,88.0,13.1,84.0,"Red clay" to "Osei",game),
            Look("day",0,0,2,"0|6:0,0,4,3;2:0,3,2,2,3;1:2,3,2,2,3;3:0,5,4,2,1",52,false,31.0,10.3,56.0,"Tidal pools" to "Nora Vale",web),
            Look("agents-lime",1,2,1,"",70,true,40.0,9.0,60.0,"Night bus" to "Ivo Marsh",game,true),
            Look("agents-rose",1,3,0,"",55,false,26.0,8.0,52.0,"Wren" to "Wren",data),
            Look("running-cobalt",2,1,0,"",61,true,54.0,10.0,63.0,"Lune" to "Lune",web),
            Look("running-day",2,0,2,"",33,false,33.0,9.0,51.0,"Tidal pools" to "Nora Vale",home),
            Look("day-lime",3,2,0,"",82,true,29.0,7.0,48.0,"Night bus" to "Ivo Marsh",game),
            Look("day-cobalt",3,1,2,"",47,false,35.0,9.0,58.0,"Paper boats" to "Lune",web))
        for ((k,l) in all.withIndex()) {
            val demo = Demo(kotlin.random.Random(100+k))
            fun set(name: String,value: Any) = Demo::class.java.getDeclaredField(name).apply { isAccessible = true }.set(demo,value)
            set("battery",l.battery); set("charging",l.charging); set("cpu",l.cpu); set("mem",l.memory); set("temp",l.temp); set("titles",l.jobs)
            // Asking again also names the agents again. Without a question they are all at work.
            demo.event("ask")
            if (!l.asks) demo.decide(true)
            demo.feed = demo.feed.copy(day=demo.history(24).day,playing=kotlinx.serialization.json.JsonObject(demo.feed.playing!!+mapOf(
                "title" to kotlinx.serialization.json.JsonPrimitive(l.song.first),"artist" to kotlinx.serialization.json.JsonPrimitive(l.song.second))),
                limits=demo.feed.limits.mapIndexed { i,o -> kotlinx.serialization.json.JsonObject(o+("used" to kotlinx.serialization.json.JsonPrimitive((17+k*23+i*31)%84+6))) })
            val app = org.robolectric.RuntimeEnvironment.getApplication() as Tandem
            app.look.edit().putInt("theme",l.theme).putInt("ground",l.ground).commit()
            film(l.tab,demo,demo.feed) {
                if (l.layout.isNotEmpty()) app.board.set(readLayout(l.layout)!!)
                frames(70)
                shots = listOf(Shot("wall/${l.name}",scale=if (draft) 1f else 2f))
                val count = if (draft) 2 else 60
                frames(count)
                if (l.tab==0 || l.tab==1) { down(180f,600f); frames(2); drag(180f,600f,180f,430f,50); frames(4); up(180f,430f); frames(count) }
                else if (l.tab==2) { tap(163f,147f); frames(count+54) }
                else { tap(265f,226f); frames(count); tap(95f,335f); frames(50) }
            }
        }
    }
    /** What the tall film shows two at a time, each in the colours of somebody's own. The finger does what it would do on a phone. */
    @Test fun pairs() {
        fun look(theme: Int,ground: Int) {
            val app = org.robolectric.RuntimeEnvironment.getApplication() as Tandem
            app.look.edit().putInt("theme",theme).putInt("ground",ground).commit()
        }
        fun Camera.take(name: String,scene: ()->Unit) {
            frames(70)
            shots = listOf(Shot("pairs/$name",scale=if (draft) 1f else 2f))
            scene()
            frames(REST)
        }
        val feed = Demo(kotlin.random.Random(7))
        look(0,0)
        org.robolectric.RuntimeEnvironment.getApplication().let { (it as Tandem).drafts["1"] = "Fix those two as well" }
        film(1,feed,feed.openTalk("1"),content={ app -> app.feed.agents?.firstOrNull { it.str("id")=="1" }?.let { Conversation(it) {} } }) {
            take("talk") { frames(LEFT); tap(318f,740f); frames(110) }
        }
        val files = Demo(kotlin.random.Random(7))
        look(3,2)
        film(0,files,files.feed,content={ FilesScreen {} }) {
            val rows = app.link.files.rows
            val video = Transfer("a","Holiday video.mp4",84000000,20000000,false,speed=9000000)
            rows.addAll(listOf(video,Transfer("b","Slides.pdf",2100000,2100000,true,"done")))
            take("files") {
                frames(RIGHT) { i -> rows[0] = video.copy(sent=20000000L+64000000L*(i+1)/RIGHT) }
                rows[0] = video.copy(sent=84000000,state="done")
                frames(60)
            }
            rows.clear()
        }
        val music = Demo(kotlin.random.Random(11))
        look(1,2)
        fun song(title: String,artist: String,cover: String) {
            music.feed = music.feed.copy(agents=emptyList(),playing=kotlinx.serialization.json.JsonObject(music.feed.playing!!+mapOf(
                "title" to kotlinx.serialization.json.JsonPrimitive(title),"artist" to kotlinx.serialization.json.JsonPrimitive(artist),
                "art" to kotlinx.serialization.json.JsonObject(mapOf("hash" to kotlinx.serialization.json.JsonPrimitive(cover))))))
        }
        song("Tidal pools","Nora Vale","pools")
        (org.robolectric.RuntimeEnvironment.getApplication() as Tandem).cover = "pools" to pools()
        film(0,music,music.feed) {
            app.board.set(readLayout("1|6:0,0,4,3;0:0,3,2,2,3;1:2,3,2,2,2;3:0,5,4,2,1")!!)
            take("music") {
                // The laptop answers with the next song.
                frames(RIGHT)
                tap(NEXT.first,NEXT.second); frames(4)
                song("Paper boats","Lune","boats")
                app.cover = "boats" to boats()
                app.feed = music.feed
                frames(80)
            }
        }
        val open = Demo(kotlin.random.Random(7))
        look(2,0)
        film(0,open,open.feed,content={ TerminalScreen {} }) { take("sessions") { frames(LEFT); tap(156f,528f); frames(80) } }
        val busy = Demo(kotlin.random.Random(23))
        look(0,2)
        film(2,busy,busy.feed) { take("running") { frames(RIGHT); tap(163f,147f); frames(60) } }
        look(0,0)
    }
    private fun cover(draw: android.graphics.Canvas.(android.graphics.Paint)->Unit) =
        android.graphics.Bitmap.createBitmap(720,720,android.graphics.Bitmap.Config.ARGB_8888).also { android.graphics.Canvas(it).draw(android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG)) }
    /** The covers of two records that don't exist: pools left by the tide, and paper boats under a low sun. */
    private fun pools() = cover { paint ->
        drawColor(0xfff2c38f.toInt())
        val water = listOf(0xffe59a62,0xfffbe6c4,0xff7fd1c7,0xff2fa7a6,0xff14697d,0xff0b3d59)
        for ((x,y,r) in listOf(Triple(520f,330f,215f),Triple(230f,560f,150f),Triple(655f,585f,95f),Triple(330f,190f,85f))) water.forEachIndexed { i,c ->
            paint.color = c.toInt()
            val k = r*(1f-i*0.15f)
            save(); rotate(-18f,x,y); drawOval(x-k*1.12f+i*5,y-k*0.86f+i*4,x+k*1.12f+i*5,y+k*0.86f+i*4,paint); restore()
        }
        paint.color = 0xffff6b4a.toInt()
        val star = android.graphics.Path()
        for (i in 0 until 10) {
            val a = Math.PI*i/5-Math.PI/2; val r = if (i%2==0) 62f else 26f
            val x = (555+r*Math.cos(a)).toFloat(); val y = (350+r*Math.sin(a)).toFloat()
            if (i==0) star.moveTo(x,y) else star.lineTo(x,y)
        }
        star.close(); drawPath(star,paint)
    }
    private fun boats() = cover { paint ->
        drawColor(0xffff8f5a.toInt())
        paint.color = 0xffffd27a.toInt(); drawCircle(535f,300f,125f,paint)
        fun wave(top: Float,color: Long,shift: Float) {
            paint.color = color.toInt()
            val p = android.graphics.Path().apply { moveTo(0f,720f); lineTo(0f,top) }
            for (x in 0..720 step 8) p.lineTo(x.toFloat(),top+13f*Math.sin((x+shift)/52.0).toFloat())
            p.lineTo(720f,720f); p.close(); drawPath(p,paint)
        }
        fun boat(x: Float,y: Float,s: Float) {
            fun shape(color: Long,vararg at: Float) {
                paint.color = color.toInt()
                drawPath(android.graphics.Path().apply { moveTo(x+at[0]*s,y+at[1]*s); for (i in 2 until at.size step 2) lineTo(x+at[i]*s,y+at[i+1]*s); close() },paint)
            }
            shape(0xfffffaf0,-34f,0f,0f,-62f,0f,0f); shape(0xffe3dccf,34f,0f,0f,-62f,0f,0f)
            shape(0xffffffff,-80f,-22f,80f,-22f,48f,30f,-48f,30f); shape(0xffd5cdbf,0f,2f,80f,-22f,48f,30f,-48f,30f)
        }
        wave(350f,0xff4b57c9,0f); boat(610f,352f,0.62f)
        wave(400f,0xff2c3aa0,90f); boat(465f,420f,1.15f)
        wave(462f,0xff18226b,30f)
    }
    private companion object {
        /** When the finger comes down in [pairs], in pictures: first on the left phone, then on the right one. Their clicks are at the same times in wall.json. */
        const val LEFT = 44
        const val RIGHT = 80
        const val REST = 60
        val NEXT = 118f to 540f
        /** Cobalt, lime, rose, and back to vermilion. */
        val SWATCHES = listOf(180f to 173f,290f to 173f,68f to 280f,68f to 173f)
        const val OPEN = 190f
        const val HOLD = 520f
    }
}
