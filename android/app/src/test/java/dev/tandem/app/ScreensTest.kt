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
    @Test fun agents() = render(1,"agents")
    @Test fun running() = render(2,"running")
    @Test fun day() = render(3,"day")
    @Test fun look() = render(4,"look")

    private fun render(tab: Int,name: String) {
        val driver = Robolectric.buildActivity(MainActivity::class.java).setup()
        try {
            val activity = driver.get()
            val app = activity.app
            if (tab>=0) {
                app.tryDemo()
                app.feed = Demo(kotlin.random.Random(7),1735689600000L).feed
            }
            activity.findViewById<android.view.ViewGroup>(android.R.id.content).removeAllViews()
            activity.setContent {
                val p = Palette(speed=0.0)
                CompositionLocalProvider(appState provides app,palette provides p,clock provides 1735689600000L) {
                    Box(Modifier.fillMaxSize().background(p.bg)) {
                        if (tab<0) PairScreen {} else Dashboard(tab)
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
            assertTrue("Empty screen",pixels.count { it==pColor() }>1000)
            if (tab>=0) {
                // Check the selected pill as well as the image. This catches the
                // activity content surviving into a second render in the same JVM.
                val centers = IntArray(5) { i -> (20*3+(i+0.5)*192).toInt() }
                val selected = centers.map { x ->
                    (2090 until 2298).sumOf { y -> (x-64 until x+64).count { pixels[y*1080+it]==pColor() } }
                }
                assertEquals(name,tab,selected.indices.maxBy { selected[it] })
            }
        } finally { driver.pause().stop().destroy() }
    }
    private fun pColor() = Palette().field.toArgb()
}
