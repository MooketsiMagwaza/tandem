package dev.tandem.app

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.compose.ui.graphics.toArgb
import android.os.Looper
import android.view.View
import androidx.activity.compose.setContent
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.background
import androidx.compose.ui.Modifier
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(sdk=[35],qualifiers="en-rUS-w360dp-h780dp-normal-port-xxhdpi")
class ScreensTest {
    @Test fun pairing() = render(-1,"pairing")
    @Test fun home() = render(0,"home")
    /** Every tile style and size, with music on the laptop. */
    @Test fun styles() = render(0,"home-styles",grid="0|4:0,0,2,2,2;1:2,0,2,2,3;6:0,2,4,2;2:0,4,4,3,1;3:0,7,1,1;5:1,7,2,1;7:0,8,4,3;8:0,11,2,1;9:2,11,1,1;10:3,11,1,1")
    @Test fun files() = render(0,"files","1") {
        val files = appState.current.link.files
        if (files.rows.isEmpty()) {
            files.rows.addAll(listOf(Transfer("a","Holiday video.mp4",84000000,31000000,false,speed=9400000),Transfer("b","Slides.pdf",2100000,2100000,true,"done")))
            files.queue.add(Pick(android.net.Uri.parse("content://demo/1"),"Coast.jpg",4200000))
        }
        FilesScreen {}
    }
    @Test fun devices() = render(0,"devices","1") {
        NetworkPanel {}
    }
    @Test fun sessions() = render(0,"sessions","1") { Sessions(Modifier.fillMaxSize(),androidx.activity.compose.LocalActivity.current as MainActivity) }
    @Test fun agents() = render(1,"agents")
    @Test fun agent() = render(1,"agent","1") { Detail(it) {} }
    @Test fun conversation() = render(1,"conversation","1") { Conversation(it) {} }
    @Test fun readOnly() = render(1,"read-only","3") { Conversation(it) {} }
    @Test fun running() = render(2,"running")
    @Test fun day() = render(3,"day")
    @Test fun look() = render(4,"look")
    /** For the website, whose page takes on the app's themes. site/tools/shots.mjs picks these up. */
    @Test fun siteHome() = render(0,"site-home",theme=2)
    @Test fun siteAgents() = render(1,"site-agents",theme=2)
    @Test fun siteDay() = render(3,"site-day",theme=2)

    /** For the picture on the GitHub profile, in blue. video/tools/cover.sh picks it up. */
    @Test fun coverAgents() = render(1,"cover-agents",theme=1)

    /** What each tab looks like before the laptop has answered. */
    @Test fun waitingHome() = render(0,"waiting-home",feed=Feed())
    @Test fun waitingAgents() = render(1,"waiting-agents",feed=Feed())
    @Test fun waitingRunning() = render(2,"waiting-running",feed=Feed())
    @Test fun waitingDay() = render(3,"waiting-day",feed=Feed())

    /** Tried for a while without an answer. */
    private val gone = Feed(lost=1735689600000L-60000)
    @Test fun offlineHome() = render(0,"offline-home",feed=Demo(kotlin.random.Random(7),1735689600000L).feed.copy(online=false,agents=null,procs=null,day=null,playing=null,
        lost=1735689600000L-60000,seen=1735689600000L-720000))
    @Test fun offlineAgents() = render(1,"offline-agents",feed=gone)
    @Test fun offlineRunning() = render(2,"offline-running",feed=gone)
    @Test fun offlineDay() = render(3,"offline-day",feed=gone)
    /** Connected, but nothing has come in yet, or there is nothing to show. */
    @Test fun answeredHome() = render(0,"answered-home",feed=Feed(online=true))
    @Test fun emptyAgents() = render(1,"empty-agents",feed=Feed(online=true,agents=emptyList(),tools=parse("""{"claude":{"installed":true},"codex":{"installed":false}}""")))
    @Test fun gallery() = render(0,"gallery","1") { Gallery(appState.current.feed) {} }

    private fun render(tab: Int,name: String,open: String?=null,grid: String?=null,feed: Feed?=null,theme: Int=0,content: @androidx.compose.runtime.Composable (Obj)->Unit={}) {
        val driver = Robolectric.buildActivity(MainActivity::class.java).setup()
        try {
            val activity = driver.get()
            val app = activity.app
            if (tab>=0) {
                app.tryDemo()
                app.look.edit().putString("home",grid).commit()
                val demo = Demo(kotlin.random.Random(7),1735689600000L)
                app.feed = if (open==null) demo.feed else demo.openTalk(open)
                if (grid!=null) app.feed = app.feed.copy(history=List(6) { i -> List(48) { 0.45+0.4*kotlin.math.sin(it/5.0+i) } },
                    playing=parse("""{"app":"spotify","title":"Night Drive","artist":"The Placeholders","playing":true}"""))
                if (feed!=null) app.feed = feed
            }
            activity.findViewById<android.view.ViewGroup>(android.R.id.content).removeAllViews()
            activity.setContent {
                val p = Palette(theme,speed=0.0)
                CompositionLocalProvider(appState provides app,palette provides p,clock provides 1735689600000L) {
                    Box(Modifier.fillMaxSize().background(p.bg)) {
                        if (tab<0) PairScreen {} else if (open!=null) content(app.feed.agents!!.first { it.str("id")==open }) else Dashboard(tab)
                    }
                }
            }
            shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(350))
            val view = activity.findViewById<View>(android.R.id.content)
            fun exact(n: Int) = View.MeasureSpec.makeMeasureSpec(n,View.MeasureSpec.EXACTLY)
            view.measure(exact(1080),exact(2340))
            view.layout(0,0,1080,2340)
            val image = Bitmap.createBitmap(1080,2340,Bitmap.Config.ARGB_8888)
            view.draw(Canvas(image))
            val dir = File("build/screens").apply { mkdirs() }
            File(dir,"$name.png").outputStream().use { assertTrue(image.compress(Bitmap.CompressFormat.PNG,100,it)) }
            assertEquals(3f,view.resources.displayMetrics.density,0.01f)
            val pixels = IntArray(1080*2340)
            image.getPixels(pixels,0,1080,0,0,1080,2340)
            assertTrue("Empty screen",pixels.distinct().size>60)
            if (tab>=0 && open==null) {
                // Check the selected pill as well as the image. This catches the
                // activity content surviving into a second render in the same JVM.
                val field = Palette(theme).field.toArgb()
                val centers = IntArray(5) { i -> (20*3+(i+0.5)*192).toInt() }
                val selected = centers.map { x ->
                    (2090 until 2298).sumOf { y -> (x-64 until x+64).count { pixels[y*1080+it]==field } }
                }
                assertEquals(name,tab,selected.indices.maxBy { selected[it] })
            }
        } finally { driver.pause().stop().destroy() }
    }
}
