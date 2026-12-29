@file:OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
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
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*
import kotlinx.coroutines.*
import kotlin.math.*

data class Theme(val title: String,val field: Color,val detail: Color,val accent: Color)
val colors = listOf(
    Theme("Vermilion",Color(0xffff4b2b),Color(0xff1b0703),Color(0xffff6a4d)),
    Theme("Cobalt",Color(0xff2f4bff),Color(0xfff4f2ff),Color(0xff93a3ff)),
    Theme("Lime",Color(0xffc9f03a),Color(0xff151a02),Color(0xffc9f03a)),
    Theme("Rose",Color(0xffff9fc8),Color(0xff2d0619),Color(0xffff9fc8)),
    Theme("Bone",Color(0xffe8e2d8),Color(0xff171310),Color(0xffe8e2d8)),
    Theme("Ember",Color(0xff2a1511),Color(0xffff7657),Color(0xffff7657))
)
data class Palette(val theme: Int=0,val ground: Int=0,val shape: Int=0,val cols: Int=54,val speed: Double=1.0,
                   /** Orbs say that something is working, so they keep moving when the rest is set to Still. */
                   val orbs: Double=speed) {
    val field = colors[theme].field
    val fink = colors[theme].detail
    val bg = listOf(Color(0xff12100e),Color.Black,Color(0xfff3f0ec))[ground]
    val card = listOf(Color(0xff1f1b18),Color(0xff141210),Color.White)[ground]
    val chip = listOf(Color(0xff2d2824),Color(0xff25211e),Color(0xffe3ded8))[ground]
    val ink = if (ground==2) Color(0xff16120f) else Color(0xfff5efe7)
    val dim = if (ground==2) Color(0xff645b53) else Color(0xffaca298)
    val acc = when {
        ground!=2 -> colors[theme].accent
        theme in 2..4 -> Color(0xff7a6f64)
        theme==5 -> Color(0xffd9472a)
        else -> field
    }
    fun ms(n: Int) = if (speed==0.0) 0 else n
}
val palette = compositionLocalOf { Palette() }
val appState = staticCompositionLocalOf<Tandem> { error("No application") }
val clock = compositionLocalOf { 1L }
val enter = compositionLocalOf { 0 }
val springCurve = CubicBezierEasing(0.3f,1.35f,0.4f,1f)
val css = CubicBezierEasing(0.25f,0.1f,0.25f,1f)
val inter = FontFamily(*listOf(400,500,600,800).map {
    Font(R.font.inter,FontWeight(it),variationSettings=FontVariation.Settings(FontVariation.weight(it)))
}.toTypedArray())
val doto = FontFamily(Font(R.font.doto,FontWeight.Black,variationSettings=FontVariation.Settings(FontVariation.weight(900))))
val fill = Modifier.fillMaxWidth()
fun Modifier.panel(c: Color,r: Int) = clip(RoundedCornerShape(r.dp)).background(c)
fun Modifier.pad() = padding(horizontal=16.dp)
@Composable fun Space(n: Int) = Spacer(Modifier.height(n.dp))
@Composable fun T(s: String,n: Int=16,c: Color=palette.current.ink,w: Int=400,m: Modifier=Modifier,
                 lines: Int=Int.MAX_VALUE,h: Float=1.5f,ls: Float=0f,center: Boolean=false,font: FontFamily=inter) {
    Text(s,m,color=c,fontSize=n.sp,fontWeight=FontWeight(w),fontFamily=font,lineHeight=(n*h).sp,
        letterSpacing=ls.em,maxLines=lines,overflow=TextOverflow.Ellipsis,
        textAlign=if (center) TextAlign.Center else TextAlign.Start,
        style=TextStyle(platformStyle=PlatformTextStyle(includeFontPadding=false),
            lineHeightStyle=LineHeightStyle(LineHeightStyle.Alignment.Center,LineHeightStyle.Trim.None)))
}
@Composable fun T(s: AnnotatedString,n: Int=16,c: Color=palette.current.ink,lines: Int=Int.MAX_VALUE,m: Modifier=Modifier) {
    Text(s,m,color=c,fontSize=n.sp,fontFamily=inter,lineHeight=(n*1.45f).sp,maxLines=lines,overflow=TextOverflow.Ellipsis)
}
/** A filled field that rounds with everything else. The hint stays as its label for screen readers. */
@Composable fun Field(value: String,change: (String)->Unit,hint: String,m: Modifier=Modifier,hide: Boolean=false,lines: Int=1,
                      keys: androidx.compose.foundation.text.KeyboardOptions=androidx.compose.foundation.text.KeyboardOptions.Default,
                      actions: androidx.compose.foundation.text.KeyboardActions=androidx.compose.foundation.text.KeyboardActions.Default) {
    val p = palette.current
    androidx.compose.foundation.text.BasicTextField(value,change,m.fillMaxWidth().semantics { contentDescription = hint },
        textStyle=TextStyle(p.ink,16.sp,FontWeight(500),fontFamily=inter,lineHeight=22.sp),
        singleLine=lines==1,maxLines=lines,cursorBrush=SolidColor(p.acc),keyboardOptions=keys,keyboardActions=actions,
        visualTransformation=if (hide) androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None) { inner ->
        Box(Modifier.heightIn(min=56.dp).panel(p.card,28).padding(horizontal=20.dp,vertical=15.dp),Alignment.CenterStart) {
            if (value.isEmpty()) T(hint,16,p.dim,lines=1)
            inner()
        }
    }
}
@Composable fun Figures(s: String,n: Int,c: Color,ls: Float=-0.05f,h: Float=1f,m: Modifier=Modifier) {
    T(s,n,c,900,m,1,h,ls,font=doto)
}
@Composable fun Digits(s: String,n: Int,c: Color,ls: Float=-0.06f) {
    val p = palette.current
    key(s.length) {
        Row(Modifier.height(n.dp).clipToBounds()) {
            for (letter in s) {
                if (!letter.isDigit()) Figures(letter.toString(),n,c,ls)
                else {
                    val digit by animateFloatAsState(letter.digitToInt().toFloat(),tween(p.ms(700),easing=springCurve))
                    Column(Modifier.wrapContentHeight(Alignment.Top,unbounded=true).graphicsLayer { translationY = -digit*n.dp.toPx() }) {
                        for (i in 0..9) Figures(i.toString(),n,c,ls,m=Modifier.requiredHeight(n.dp))
                    }
                }
            }
        }
    }
}
@Composable fun Chip(text: String,selected: Boolean=false,action: ()->Unit) {
    val p = palette.current
    val background by animateColorAsState(if (selected) p.field else p.chip,tween(p.ms(250),easing=css))
    val color by animateColorAsState(if (selected) p.fink else p.ink,tween(p.ms(250),easing=css))
    Box(Modifier.heightIn(min=44.dp).panel(background,22).clickable(onClick=action).padding(horizontal=18.dp),Alignment.Center) {
        T(text,15,color,500)
    }
}
@Composable fun Section(s: String) {
    Space(24)
    T(s,w=600)
    Space(10)
}
@Composable fun Heading(title: String,summary: String="") {
    val p = palette.current
    Row(fill.arrive(0).padding(start=20.dp,end=20.dp,top=32.dp,bottom=18.dp),
        verticalAlignment=Alignment.Bottom,horizontalArrangement=Arrangement.SpaceBetween) {
        T(title,34,p.ink,600,lines=1,h=1f,ls=-0.035f)
        T(summary,14,p.dim,m=Modifier.weight(1f).wrapContentWidth(Alignment.End),lines=1)
    }
}
internal val calm = CubicBezierEasing(0.22f,0.9f,0.25f,1f)
@Composable fun Modifier.arrive(index: Int,detail: Boolean=false): Modifier {
    val p = palette.current
    val direction = enter.current
    val d = remember { direction }
    if (p.speed==0.0 || (!detail && (index>=14 || d==0))) return this
    val a = remember { Animatable(0f) }
    LaunchedEffect(Unit) {
        a.animateTo(1f,tween(if (detail) 420 else 320,if (detail) 40+index*18 else index*10,calm))
    }
    return graphicsLayer {
        alpha = a.value.coerceIn(0f,1f)
        if (detail) translationY = (1-a.value)*28.dp.toPx()
        else translationX = (1-a.value)*d*30.dp.toPx()
    }
}
@Composable fun IconAt(i: Int,c: Color,w: Int=22,m: Modifier=Modifier) {
    val path = remember(i) {
        val strings = listOf("M2 20h20","","M4 6h16M4 12h11M4 18h6","M4 19v-5M9 19V9M14 19v-8M19 19V5",
            "M4 8h9M19 8h1M4 16h1M11 16h9","M9 5l7 7-7 7","M15 5l-7 7 7 7",
            "M6 6l12 12M18 6L6 18","M8 8l-4 4 4 4M16 8l4 4-4 4M4 12h16",
            "M7 20V5M3.5 8.5L7 5l3.5 3.5M17 4v15M13.5 15.5L17 19l3.5-3.5","M8 5H5v16h14V5h-3M9 3h6v4H9Z","M5 11h14v10H5ZM8 11V7a4 4 0 0 1 8 0v4",
            "M6 11a6 6 0 0 0 12 0M12 17v4M9 21h6M12 3a3 3 0 0 1 3 3v5a3 3 0 0 1 -6 0v-5a3 3 0 0 1 3 -3Z",
            "M4 4h16v13H10l-6 4ZM8 9h8M8 13h5")
        requireNotNull(androidx.core.graphics.PathParser.createPathFromPathData(strings[i])).also {
            when (i) {
                0 -> it.addRoundRect(4f,5f,20f,16f,2f,2f,android.graphics.Path.Direction.CW)
                1 -> it.addCircle(12f,12f,3f,android.graphics.Path.Direction.CW)
                4 -> {
                    it.addCircle(16f,8f,2.6f,android.graphics.Path.Direction.CW)
                    it.addCircle(8f,16f,2.6f,android.graphics.Path.Direction.CW)
                }
            }
        }
    }
    val paint = remember { android.graphics.Paint(1).apply {
        style = android.graphics.Paint.Style.STROKE
        strokeWidth = 2f
        strokeCap = android.graphics.Paint.Cap.ROUND
        strokeJoin = android.graphics.Paint.Join.ROUND
    } }
    val dash = remember { android.graphics.DashPathEffect(floatArrayOf(1f,4.6f),0f) }
    Canvas(m.size(w.dp)) {
        val g = drawContext.canvas.nativeCanvas
        g.save()
        g.scale(size.width/24,size.width/24)
        paint.color = c.toArgb()
        g.drawPath(path,paint)
        if (i==1) {
            paint.pathEffect = dash
            g.drawCircle(12f,12f,9f,paint)
            paint.pathEffect = null
        }
        g.restore()
    }
}
/** [place] is where the pages are, in tabs. It is read while drawing, so the bar moves along with the finger. */
@Composable fun Nav(tab: Int,place: ()->Float={ tab.toFloat() },select: (Int)->Unit) {
    val p = palette.current
    val color by animateColorAsState(p.field,tween(p.ms(500),easing=css))
    Box(fill.padding(14.dp).height(70.dp).shadow(14.dp,RoundedCornerShape(35.dp))
        .panel(p.ink,35).padding(6.dp)) {
        Box(Modifier.fillMaxWidth(0.2f).fillMaxHeight().graphicsLayer { translationX = size.width*place().coerceIn(0f,4f) }.panel(color,29))
        Row(Modifier.fillMaxSize()) {
            listOf("Home","Agents","Running","Day","Look").forEachIndexed { i,s ->
                val on = tab==i
                val k by animateFloatAsState(if (on) 1f else 0f,tween(p.ms(360),easing=calm))
                val ink by animateColorAsState(if (on) p.fink else p.bg,tween(p.ms(300),easing=css))
                Column(Modifier.weight(1f).fillMaxHeight().clip(RoundedCornerShape(29.dp)).semantics { selected = on; role = Role.Tab }.clickable { select(i) },
                    Arrangement.Center,Alignment.CenterHorizontally) {
                    IconAt(i,ink,m=Modifier.graphicsLayer {
                        scaleX = 1+0.12f*k
                        scaleY = scaleX
                        translationY = -k*density
                    })
                    Space(1)
                    T(s,13,ink,500,lines=1)
                }
            }
        }
    }
}
@Composable fun ToastPill(s: String) {
    val p = palette.current
    var message by remember { mutableStateOf("") }
    if (s.isNotEmpty()) SideEffect { message = s }
    val k by animateFloatAsState(if (s.isEmpty()) 0f else 1f,tween(p.ms(550),easing=springCurve))
    val opacity by animateFloatAsState(if (s.isEmpty()) 0f else 1f,tween(p.ms(200),if (s.isEmpty()) 0 else p.ms(200),css))
    Box(fill.padding(top=10.dp),Alignment.TopCenter) {
        Box(Modifier.width(330.dp).height(52.dp).graphicsLayer {
            clip = true
            shape = object: Shape {
                override fun createOutline(size: Size,layoutDirection: LayoutDirection,density: Density): Outline {
                    val x = size.width*(1-k)/2
                    val y = size.height*(1-k)/2
                    return Outline.Rounded(RoundRect(x,y,size.width-x,size.height-y,CornerRadius(26*density.density)))
                }
            }
        }.background(Color.Black),Alignment.Center) {
            T(message,15,Color(0xfff5efe7),500,Modifier.alpha(opacity),1)
        }
    }
}
