package dev.tandem.app

import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.*
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import androidx.compose.ui.graphics.toArgb
import androidx.glance.*
import androidx.glance.action.clickable
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.*
import androidx.glance.layout.fillMaxSize

class Quick: TileService() {
    override fun onStartListening() {
        super.onStartListening()
        val f = app.feed.takeUnless { app.demo } ?: Feed()
        qsTile?.apply {
            state = if (f.online) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
            label = "Tandem"+if (f.demo) " · Demo" else ""
            val b = f.stats.obj("battery").num("level")
            subtitle = (if (b==null) "—" else b.whole()+"%")+" · "+(f.agents?.size ?: "—")+" agents"+if (f.online) "" else " · Offline"
            updateTile()
        }
    }
    // The Intent overload is reachable only before 34. Newer devices use PendingIntent.
    @android.annotation.SuppressLint("StartActivityAndCollapseDeprecated")
    override fun onClick() {
        val i = Intent(this,MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        if (Build.VERSION.SDK_INT>=34) startActivityAndCollapse(PendingIntent.getActivity(this,0,i,PendingIntent.FLAG_IMMUTABLE))
        else {
            @Suppress("DEPRECATION")
            startActivityAndCollapse(i)
        }
    }
}

private fun snapshot(ctx: Context,w: Float,h: Float,kind: Int,feed: Feed): Bitmap {
    val app = ctx.app
    val p = Palette(app.look.getInt("theme",0),shape=app.look.getInt("shape",0))
    val scale = ctx.resources.displayMetrics.density.coerceAtMost(2f)
    val bitmap = Bitmap.createBitmap((w*scale).toInt(),(h*scale).toInt(),Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.scale(scale,scale)
    val paint = Paint(Paint.ANTI_ALIAS_FLAG)
    val square = kind!=2
    val battery = kind==0
    val radius = if (square) 30f else 27f
    paint.color = if (battery) p.field.toArgb() else 0xff14110f.toInt()
    canvas.drawRoundRect(0f,0f,w,h,radius,radius,paint)
    val ink = if (battery) p.fink.toArgb() else 0xfff3ede5.toInt()
    paint.color = ink
    paint.typeface = Typeface.create(ctx.resources.getFont(R.font.inter),500,false)
    paint.fontVariationSettings = "'wght' 500"
    paint.textSize = 14f
    val demo = if (feed.demo) "Demo · " else ""
    val offline = if (feed.online) "" else "Offline · "
    val all = feed.agents
    val needs = all?.count { it.str("state")=="needs" }
    val working = all?.count { it.str("state")=="work" }
    val agent = all?.firstOrNull { it.str("state")=="work" } ?: all?.firstOrNull()
    val summary = when {
        needs==null -> "—"
        needs>0 -> "$needs agent"+(if (needs==1) "" else "s")+" needs you"
        else -> "$working agents working"
    }
    fun line(s: String,x: Float,y: Float,room: Float) {
        val text = android.text.TextUtils.ellipsize(s,android.text.TextPaint(paint),room.coerceAtLeast(1f),android.text.TextUtils.TruncateAt.END)
        canvas.drawText(text,0,text.length,x,y,paint)
    }
    if (battery) {
        val (l,r) = feed.stats.caption(0,feed.laptop)
        val caption = if (l=="On battery") r else l
        line(demo+offline+caption,16f,30f,w-32)
        paint.typeface = Typeface.create(ctx.resources.getFont(R.font.doto),900,false)
        paint.fontVariationSettings = "'wght' 900"
        paint.textSize = 50f
        paint.letterSpacing = -0.05f
        val v = feed.stats.value(0)
        line(if (v=="—") v else "$v%",16f,h-16,w-32)
    } else {
        val state = if (square) (if (needs!=null && needs>0) "needs" else "work") else agent.str("state")
        val size = if (square) 56f else 40f
        if (state!=null && all!=null) {
            canvas.save()
            canvas.translate(if (square) 12f else 8f,if (square) 12f else (h-40)/2)
            // The canvas is scaled to dp already.
            OrbPainter().draw(canvas,if (square) orbFor(state) else agent.orb(),size,1f,ink,0.6)
            canvas.restore()
        }
        if (square) {
            val text = android.text.StaticLayout.Builder.obtain(demo+offline+summary,0,(demo+offline+summary).length,
                android.text.TextPaint(paint),(w-32).toInt().coerceAtLeast(1)).setMaxLines(2)
                .setEllipsize(android.text.TextUtils.TruncateAt.END).build()
            canvas.translate(16f,h-16-text.height)
            text.draw(canvas)
        } else {
            val runtime = agent.elapsed(System.currentTimeMillis())
            val space = paint.measureText(runtime)
            line(demo+offline+(agent.str("title") ?: "—"),58f,h/2+5,w-86-space)
            paint.color = colors[p.theme].accent.toArgb()
            canvas.drawText(runtime,w-18-space,h/2+5,paint)
        }
    }
    return bitmap
}
abstract class TandemWidget(private val kind: Int): GlanceAppWidget() {
    override val sizeMode = SizeMode.Exact
    override suspend fun provideGlance(context: Context,id: GlanceId) {
        provideContent {
            val size = LocalSize.current
            val app = context.app
            val rev = app.revision
            val feed = app.feed.takeUnless { app.demo } ?: Feed()
            val image = androidx.compose.runtime.remember(size,feed,rev) {
                snapshot(context,size.width.value.coerceIn(1f,400f),size.height.value.coerceIn(1f,240f),kind,feed)
            }
            Image(ImageProvider(image),"Tandem",GlanceModifier.fillMaxSize().clickable(
                actionStartActivity(Intent(context,MainActivity::class.java))))
        }
    }
}
class BatterySquare: TandemWidget(0)
class AgentSquare: TandemWidget(1)
class AgentPill: TandemWidget(2)
class BatteryReceiver: GlanceAppWidgetReceiver() {
    override val glanceAppWidget = BatterySquare()
}
class AgentReceiver: GlanceAppWidgetReceiver() {
    override val glanceAppWidget = AgentSquare()
}
class PillReceiver: GlanceAppWidgetReceiver() {
    override val glanceAppWidget = AgentPill()
}
