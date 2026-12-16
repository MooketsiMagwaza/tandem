// Thinking Orbs by Jakub Antalik, https://github.com/Jakubantalik/thinking-orbs
// Ported to Kotlin from commit de85557ca220332586d070d8788c0e1d6e877a0d. The geometry is unchanged.
//
// MIT License
//
// Copyright (c) 2026 Jakub Antalik
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.
package dev.tandem.app

import kotlin.math.*

/** One instant of an orb. Opacity already includes depth, so a painter needs only one ink colour. */
class OrbFrame {
    var dots = FloatArray(4*512)
        private set
    var lines = FloatArray(6*96)
        private set
    var count = 0
        private set
    var edges = 0
        private set
    internal var smallest = 0.3
    internal fun clear() {
        count = 0
        edges = 0
    }
    internal fun dot(x: Double, y: Double, r: Double, white: Double, a: Double = 1.0) {
        if (a<0.02) return
        if (count*4==dots.size) dots = dots.copyOf(dots.size*2)
        val i = 4*count++
        dots[i] = x.toFloat()
        dots[i+1] = y.toFloat()
        dots[i+2] = max(smallest,r).toFloat()
        dots[i+3] = (a*(1-0.72*white.coerceIn(0.0,1.0))).toFloat()
    }
    internal fun line(x1: Double, y1: Double, x2: Double, y2: Double, white: Double, a: Double, w: Double) {
        if (a<0.02) return
        if (edges*6==lines.size) lines = lines.copyOf(lines.size*2)
        val i = 6*edges++
        lines[i] = x1.toFloat()
        lines[i+1] = y1.toFloat()
        lines[i+2] = x2.toFloat()
        lines[i+3] = y2.toFloat()
        lines[i+4] = (a*(1-0.72*white)).toFloat()
        lines[i+5] = w.toFloat()
    }
}

private typealias Options = Map<String,Double>
private class Projection(yaw: Double, tilt: Double, private val c: Double, private val scale: Double) {
    private val st = sin(tilt)
    private val ct = cos(tilt)
    private val sy = sin(yaw)
    private val cy = cos(yaw)
    var x = 0.0
    var y = 0.0
    var z = 0.0
    fun put(a: Double, b: Double, d: Double) {
        val z1 = -a*sy+d*cy
        x = c+(a*cy+d*sy)*scale
        y = c-(b*ct-z1*st)*scale
        z = b*st+z1*ct
    }
}
private const val TAU = 2*PI
private fun frac(x: Double) = x-floor(x)
private fun lattice(a: Double, b: Double) = frac(sin(a*12.9898+b*78.233)*43758.5453)
private fun noise(x: Double, y: Double): Double {
    val xi = floor(x)
    val yi = floor(y)
    var fx = x-xi
    var fy = y-yi
    fx = fx*fx*(3-2*fx)
    fy = fy*fy*(3-2*fy)
    val a = lattice(xi,yi)
    val b = lattice(xi+1,yi)
    val c = lattice(xi,yi+1)
    val d = lattice(xi+1,yi+1)
    return a+(b-a)*fx+(c-a)*fy+(a-b-c+d)*fx*fy
}
private fun direction(i: Int, n: Int): DoubleArray {
    val y = 1-2*(i+0.5)/n
    val r = sqrt(1-y*y)
    val a = i*PI*(3-sqrt(5.0))
    return doubleArrayOf(r*cos(a),y,r*sin(a))
}
private fun shrink(size: Double, o: Options) = (size/300).pow(o["rsPow"] ?: 0.6)
private inline fun rings(rings: Int, density: Double, each: (Int, Double, Double, Double) -> Unit) {
    for (ring in 0..rings) {
        val lat = -PI/2+ring.toDouble()/rings*PI
        val cosLat = cos(lat)
        val around = max(1,(abs(cosLat)*density).roundToInt())
        for (j in 0 until around) each(ring,cosLat,sin(lat),j.toDouble()/around*TAU)
    }
}
private fun OrbFrame.ghosts(pt: Projection, n: Int, radius: Double, rs: Double) {
    for (i in 0 until n) {
        val d = direction(i,n)
        pt.put(d[0]*radius,d[1]*radius,d[2]*radius)
        dot(pt.x,pt.y,0.8*rs,0.78,0.1+0.22*(pt.z/radius+1)/2)
    }
}

/** Three strands plait around the sphere. */
private fun OrbFrame.braid(size: Double, t: Double, o: Options) {
    val radius = size/2*0.76
    val pt = Projection(t*0.4,0.3,size/2,1.0)
    val rs = shrink(size,o)
    ghosts(pt,o.getValue("ghostN").toInt(),radius,rs)
    val n = o.getValue("strandN").toInt()
    val turns = o.getValue("turns")
    for (s in 0..2) {
        val phase = s/3.0*TAU
        for (i in 0 until n) {
            val u = (frac(i.toDouble()/n+t*0.045)*2-1)*0.96
            val a = u*PI*turns+phase
            val weave = 1+0.075*sin(u*PI*turns*2+phase*2+t*0.8)
            val r = sqrt(max(0.0,1-u*u))*radius*weave
            pt.put(cos(a)*r,u*radius*weave,sin(a)*r)
            val depth = (pt.z/radius+1)/2
            dot(pt.x,pt.y,(o.getValue("rBase")+o.getValue("rDepth")*depth)*rs,0.55-0.45*depth,
                min(1.0,(1-abs(u))/0.1)*(0.45+0.55*depth))
        }
    }
}
/** A meridian sweeps over a globe. */
private fun OrbFrame.globe(size: Double, t: Double, o: Options) {
    val spin = 0.5
    val pt = Projection(t*spin,0.4+0.06*sin(t*0.35),size/2,size/2*0.82)
    val scan = t*(spin+(1.7-spin)*(o["scanMul"] ?: 1.0))
    val rs = shrink(size,o)
    val dim = o["dimBase"] ?: 1.0
    rings(o.getValue("latRings").toInt(),o.getValue("lonDensity")) { _,c,s,lon ->
        pt.put(c*cos(lon),s,c*sin(lon))
        val depth = (pt.z+1)/2
        val gap = lon+t*spin-scan
        val d = atan2(sin(gap),cos(gap))
        val boost = exp(-(d*d)/0.18)*max(0.0,pt.z)
        dot(pt.x,pt.y,(o.getValue("rBase")+o.getValue("rDepth")*depth+o.getValue("rBoost")*boost)*rs,
            o.getValue("inkFar")-o.getValue("inkSpan")*depth,dim+(1-dim)*min(1.0,boost))
    }
}
private class Move(val axis: Int, val from: Double, val angle: Double)
/** Bands twist in quarter turns, scramble, then click back to solved. */
private fun OrbFrame.rubik(size: Double, t: Double, o: Options) {
    val pt = Projection(t*0.55,0.35+0.1*sin(t*0.9),size/2,size/2*0.82)
    val rs = shrink(size,o)
    val n = o.getValue("moveCount").toInt()
    val moves = Array(n) { i -> Move(min(2,floor(lattice(i.toDouble(),2.3)*3).toInt()),
        -1+0.5*min(3.0,floor(lattice(i.toDouble(),5.9)*4)),(if (lattice(i.toDouble(),7.7)<0.5) 1 else -1)*PI/2) }
    val amount = DoubleArray(n)
    var active = -1
    val slotTime = 0.42
    val tc = t%(2*n*slotTime+1.2)
    if (tc<2*n*slotTime) {
        val slot = floor(tc/slotTime).toInt()
        val eased = 1-(1-min(1.0,(tc-slot*slotTime)/slotTime/0.7)).pow(3)
        active = if (slot<n) slot else 2*n-1-slot
        for (i in 0 until active) amount[i] = 1.0
        amount[active] = if (slot<n) eased else 1-eased
    }
    rings(o.getValue("latRings").toInt(),o.getValue("lonDensity")) { _,c,s,lon ->
        var x = c*cos(lon)
        var y = s
        var z = c*sin(lon)
        var turning = false
        for (i in 0 until n) {
            if (amount[i]<=0) continue
            val mv = moves[i]
            val at = when (mv.axis) { 0 -> x; 1 -> y; else -> z }
            if (at<mv.from || at>=mv.from+0.5) continue
            if (i==active) turning = true
            val ca = cos(mv.angle*amount[i])
            val sa = sin(mv.angle*amount[i])
            when (mv.axis) {
                0 -> { val k = y*ca-z*sa; z = y*sa+z*ca; y = k }
                1 -> { val k = x*ca+z*sa; z = -x*sa+z*ca; x = k }
                else -> { val k = x*ca-y*sa; y = x*sa+y*ca; x = k }
            }
        }
        pt.put(x,y,z)
        val depth = (pt.z+1)/2
        dot(pt.x,pt.y,(o.getValue("rBase")+o.getValue("rDepth")*depth+(if (turning) o.getValue("rActive") else 0.0))*rs,
            o.getValue("inkFar")-o.getValue("inkSpan")*depth-(if (turning) 0.14 else 0.0))
    }
}
/** A waveform rolls through the rings. */
private fun OrbFrame.wave(size: Double, t: Double, o: Options) {
    val radius = size/2*0.874
    val pt = Projection(t*0.18,0.38,size/2,1.0)
    val rs = shrink(size,o)
    rings(o.getValue("rings").toInt(),o.getValue("lonDensity")) { ring,c,s,lon ->
        val w = 0.62*sin(t*2.1-ring*0.52)+0.38*sin(t*1.27+ring*0.83)
        val r = radius*(0.88+0.105*w)
        pt.put(c*cos(lon)*r,s*r,c*sin(lon)*r)
        val depth = (pt.z/radius+1)/2
        val crest = max(0.0,w)
        dot(pt.x,pt.y,(o.getValue("rBase")+o.getValue("rDepth")*depth)*(1+0.4*crest)*rs,0.66-0.56*depth-0.1*crest)
    }
}
private val triangle = doubleArrayOf(0.0,-0.26,0.24,0.16,-0.24,0.16)
private val square = doubleArrayOf(0.0,-0.2,0.2,-0.2,0.2,0.2,-0.2,0.2,-0.2,-0.2)
/** A point on circle, triangle or square, by share of its length from the top, clockwise. */
private fun outline(shape: Int, f: Double, out: DoubleArray) {
    if (shape==0) {
        out[0] = cos(-PI/2+f*TAU)*0.24
        out[1] = sin(-PI/2+f*TAU)*0.24
        return
    }
    val v = if (shape==1) triangle else square
    val n = v.size/2
    fun side(i: Int) = hypot(v[(i+1)%n*2]-v[i*2],v[(i+1)%n*2+1]-v[i*2+1])
    var left = f*(0 until n).sumOf(::side)
    var i = 0
    while (left>side(i) && i<n-1) left -= side(i++)
    val k = min(1.0,left/side(i))
    out[0] = v[i*2]+(v[(i+1)%n*2]-v[i*2])*k
    out[1] = v[i*2+1]+(v[(i+1)%n*2+1]-v[i*2+1])*k
}
/** A dotted outline goes from circle to triangle to square, its dots always evenly spaced. */
private fun OrbFrame.morph(size: Double, t: Double, o: Options) {
    val hold = 1.4
    val change = 0.9
    val tc = t%((hold+change)*3)
    val k = floor(tc/(hold+change)).toInt()
    val local = tc-k*(hold+change)
    val x = if (local>hold) (local-hold)/change else 0.0
    val m = x*x*(3-2*x)
    val spread = o["spread"] ?: 1.0
    val count = 160
    val pts = DoubleArray(count*2)
    val a = DoubleArray(2)
    val b = DoubleArray(2)
    for (i in 0 until count) {
        outline(k,i.toDouble()/count,a)
        outline((k+1)%3,i.toDouble()/count,b)
        pts[i*2] = (a[0]+(b[0]-a[0])*m)*spread
        pts[i*2+1] = (a[1]+(b[1]-a[1])*m)*spread
    }
    val sides = DoubleArray(count) { i -> hypot(pts[(i+1)%count*2]-pts[i*2],pts[(i+1)%count*2+1]-pts[i*2+1]) }
    val total = sides.sum()
    val n = max(6,(34*(o["iconD"] ?: 1.0)).roundToInt())
    val r = max(0.35,o.getValue("rDot")*1.35*spread*size)
    val pulse = 1+0.02*sin(local*3.1)
    var side = 0
    var done = 0.0
    for (i in 0 until n) {
        val target = i.toDouble()/n*total
        while (done+sides[side]<target && side<count-1) done += sides[side++]
        val f = if (sides[side]>0) min(1.0,(target-done)/sides[side]) else 0.0
        val next = (side+1)%count
        dot(size/2+(pts[side*2]+(pts[next*2]-pts[side*2])*f)*pulse*size,
            size/2+(pts[side*2+1]+(pts[next*2+1]-pts[side*2+1])*f)*pulse*size,r,0.1)
    }
}
/** Particles run on tilted orbits. */
private fun OrbFrame.orbits(size: Double, t: Double, o: Options) {
    val radius = size/2*0.82
    val pt = Projection(t*0.12,0.3,size/2,1.0)
    val rs = shrink(size,o)
    val ghosts = o.getValue("ghostN").toInt()
    val particles = o.getValue("particles").toInt()
    for (orbit in 0 until o.getValue("orbitN").toInt()) {
        val h1 = lattice(orbit.toDouble(),1.7)
        val h2 = lattice(orbit.toDouble(),5.2)
        val h3 = lattice(orbit.toDouble(),8.9)
        val ro = radius*(0.45+0.52*h1)
        val phi = acos(2*h2-1)
        val nx = sin(phi)*cos(h1*TAU)
        val ny = cos(phi)
        val nz = sin(phi)*sin(h1*TAU)
        val length = max(1e-6,sqrt(ny*ny+nx*nx))
        val ux = -ny/length
        val uy = nx/length
        val vx = -nz*uy
        val vy = nz*ux
        val vz = nx*uy-ny*ux
        fun place(a: Double): Double {
            pt.put((ux*cos(a)+vx*sin(a))*ro,(uy*cos(a)+vy*sin(a))*ro,vz*sin(a)*ro)
            return (pt.z/ro+1)/2
        }
        for (k in 0 until ghosts) {
            val depth = place(k.toDouble()/ghosts*TAU)
            dot(pt.x,pt.y,o.getValue("ghostR")*rs,0.72,o.getValue("ghostA")*(0.4+0.6*depth))
        }
        val speed = (0.25+0.55*h3)*(if (h3>0.5) 1 else -1)
        for (m in 0 until particles) {
            val depth = place(t*speed+m.toDouble()/particles*TAU+h2*6)
            dot(pt.x,pt.y,(o.getValue("partR")+o.getValue("partRDepth")*depth)*rs,0.3-0.22*depth)
        }
    }
}
/** A sash of strands undulates round the sphere or, face on, a ring slowly breathes. */
private fun OrbFrame.ribbon(size: Double, t: Double, o: Options) {
    val radius = size/2*0.78
    val spin = o["spin"] ?: 1.0
    val pt = Projection(t*0.1*spin,0.3,size/2,1.0)
    val rs = shrink(size,o)
    val face = (o["faceOn"] ?: 0.0)>0
    ghosts(pt,o.getValue("ghostN").toInt(),radius,rs)
    val ya = t*0.24*spin
    val ta = if (face) -0.3 else 0.55+0.3*sin(t*0.18)*spin
    val ux = cos(ya)
    val uz = sin(ya)
    val vx = -uz*sin(ta)
    val vy = cos(ta)
    val vz = ux*sin(ta)
    val nx = -uz*vy
    val ny = uz*vx-ux*vz
    val nz = ux*vy
    val mul = o["wobMul"] ?: 1.0
    val inner = if (face) radius/(1+0.85*0.23*mul) else radius
    val segs = o.getValue("segs").toInt()
    val lanes = max(1,(o.getValue("lanes")*(o["bandMul"] ?: 1.0)).roundToInt())
    val half = (lanes-1)/2.0
    for (w in 0 until lanes) {
        val lane = (w-half)*0.075
        val edge = abs(w-half)/max(1.0,half)
        for (k in 0 until segs) {
            val a = k.toDouble()/segs*TAU
            val wob = (0.16*sin(a*3-t*1.7+w*0.22)+0.07*sin(a*5+t*1.1))*mul
            val off = if (face) lane else lane+wob
            val x = ux*cos(a)+vx*sin(a)+nx*off
            val y = vy*sin(a)+ny*off
            val z = uz*cos(a)+vz*sin(a)+nz*off
            val r = inner*(if (face) 1+wob else 1.0)/sqrt(x*x+y*y+z*z)
            pt.put(x*r,y*r,z*r)
            val depth = (pt.z/radius+1)/2
            dot(pt.x,pt.y,(o.getValue("rBase")+o.getValue("rDepth")*depth)*(1-0.25*edge)*rs,
                0.52-0.44*depth+0.18*edge,0.4+0.6*depth)
        }
    }
}
/** Drifting nodes wire themselves together, and packets run between them. */
private fun OrbFrame.web(size: Double, t: Double, o: Options) {
    val pt = Projection(t*0.12,0.32,size/2,size/2*0.8*(o["spread"] ?: 1.0))
    val rs = shrink(size,o)
    val n = o.getValue("nodeN").toInt()
    val reach = o.getValue("thr")
    val nodeR = o.getValue("nodeR")
    val nodeDepth = o.getValue("nodeRDepth")
    val nodes = Array(n) { i ->
        val d = direction(i,n)
        d[0] += 0.6*(noise(i*0.31+9,t*0.24)-0.5)
        d[1] += 0.6*(noise(i*0.53+27,t*0.21)-0.5)
        d[2] += 0.6*(noise(i*0.77+55,t*0.27)-0.5)
        val l = sqrt(d[0]*d[0]+d[1]*d[1]+d[2]*d[2])
        for (k in 0..2) d[k] /= l
        d
    }
    for (i in 0 until n) for (j in i+1 until n) {
        val a = nodes[i]
        val b = nodes[j]
        val far = sqrt((a[0]-b[0]).pow(2)+(a[1]-b[1]).pow(2)+(a[2]-b[2]).pow(2))
        if (far>=reach) continue
        pt.put(a[0],a[1],a[2])
        val x = pt.x
        val y = pt.y
        val z = pt.z
        pt.put(b[0],b[1],b[2])
        line(x,y,pt.x,pt.y,0.42,(1-far/reach)*(0.3+0.55*((z+pt.z)/2+1)/2),max(0.6,o.getValue("lineW")*rs))
    }
    for (i in 0 until n) {
        pt.put(nodes[i][0],nodes[i][1],nodes[i][2])
        val depth = (pt.z+1)/2
        dot(pt.x,pt.y,(nodeR+nodeDepth*depth)*(1+0.25*sin(t*1.4+i*2.7))*rs,0.55-0.45*depth)
    }
    for (s in 0 until o.getValue("signals").toInt()) {
        val at = t*0.55+s*7.31
        val a = nodes[floor(lattice(floor(at),s*3.1+1.7)*n).toInt()]
        val b = nodes[floor(lattice(floor(at),s*5.7+4.2)*n).toInt()]
        if (a===b) continue
        val f = frac(at)
        val x = a[0]+(b[0]-a[0])*f
        val y = a[1]+(b[1]-a[1])*f
        val z = a[2]+(b[2]-a[2])*f
        val l = max(1e-6,sqrt(x*x+y*y+z*z))
        pt.put(x/l,y/l,z/l)
        val depth = (pt.z+1)/2
        dot(pt.x,pt.y,(nodeR*1.5+nodeDepth*depth)*rs,0.05,0.5+0.5*depth)
    }
}

private val shared = mapOf("rsPow" to 0.6,"rMin" to 0.3)
private val sphere = shared+mapOf("rBase" to 0.6,"rDepth" to 1.7,"lonDensity" to 40.0)
private val ribbon = shared+mapOf("lanes" to 5.0,"segs" to 88.0,"rBase" to 1.1,"rDepth" to 1.7)
private val profiles: Map<String,Options> = mapOf(
    "globe" to sphere+mapOf("latRings" to 17.0,"lonDensity" to 44.0,"rBoost" to 1.0,"inkFar" to 0.62,"inkSpan" to 0.54),
    "orbits" to shared+mapOf("orbitN" to 12.0,"ghostN" to 40.0,"ghostR" to 0.9,"ghostA" to 0.5,"particles" to 3.0,"partR" to 1.2,"partRDepth" to 1.6),
    "rubik" to sphere+mapOf("latRings" to 15.0,"moveCount" to 14.0,"rActive" to 0.3,"inkFar" to 0.62,"inkSpan" to 0.54),
    "wave" to sphere+mapOf("rings" to 15.0),
    "web" to shared+mapOf("nodeN" to 30.0,"thr" to 0.72,"signals" to 5.0,"nodeR" to 1.4,"nodeRDepth" to 1.8,"lineW" to 0.8),
    "braid" to shared+mapOf("strandN" to 52.0,"turns" to 3.0,"ghostN" to 150.0,"rBase" to 1.2,"rDepth" to 1.8),
    "ribbon" to ribbon+mapOf("ghostN" to 150.0),
    "ring" to ribbon+mapOf("ghostN" to 0.0,"faceOn" to 1.0),
    "morph" to mapOf("rDot" to 0.021,"iconD" to 1.0,"rMin" to 0.25))
private class Preset(val speed: Double, val count: Double, val size: Double, val extra: Options = emptyMap())
private fun band(count: Double, wobble: Double) = mapOf("spin" to 0.0,"bandMul" to count,"wobMul" to wobble)
private val spread = mapOf("spread" to 1.45)
/** What each state looks like: its shape, its tuning at 64 and its tuning at 20. */
private val states = mapOf(
    "working" to Triple("orbits",Preset(1.885,1.0,1.0),Preset(3.9,0.238,2.4)),
    "searching" to Triple("globe",Preset(2.015,0.42,1.15,mapOf("scanMul" to 4.08,"dimBase" to 0.45)),
        Preset(2.665,0.105,1.75,mapOf("scanMul" to 4.335,"dimBase" to 0.45))),
    "solving" to Triple("rubik",Preset(1.82,0.35,1.05),Preset(1.95,0.088,1.9)),
    "listening" to Triple("wave",Preset(4.388,0.341,1.0),Preset(3.998,0.105,1.6)),
    "connecting" to Triple("web",Preset(3.315,1.35,0.95),Preset(6.63,0.25,1.52)),
    "weaving" to Triple("braid",Preset(1.625,0.5,1.0),Preset(2.75,0.1125,1.36)),
    "composing" to Triple("ribbon",Preset(2.34,0.25,0.85,band(3.9,1.0)),Preset(3.12,0.051,1.073,band(4.94,1.0))),
    "breathing" to Triple("ring",Preset(3.24,0.25,0.956,band(3.627,0.368)),Preset(3.78,0.028,1.622,band(3.968,0.565))),
    "shaping" to Triple("morph",Preset(2.405,0.702,0.395,spread),Preset(2.08,0.53,1.011,spread)))
val orbNames get() = states.keys

private fun scaled(base: Options, count: Double, size: Double): Options {
    val out = base.toMutableMap()
    val done = mutableSetOf<String>()
    if (count!=1.0) {
        // Grids take the square root on each side, so the number of dots scales by `count`.
        for ((a,b) in listOf("latRings" to "lonDensity","rings" to "lonDensity","lanes" to "segs")) {
            if (a !in base || b !in base || a in done || b in done) continue
            for (k in listOf(a,b)) {
                out[k] = max(2.0,floor(base.getValue(k)*sqrt(count)+0.5))
                done += k
            }
        }
        for (k in listOf("orbitN","ghostN","nodeN","strandN","signals"))
            base[k]?.takeIf { it!=0.0 }?.let { out[k] = max(1.0,floor(it*count+0.5)) }
        base["iconD"]?.let { out["iconD"] = max(0.02,it*count) }
    }
    for (k in listOf("rBase","rDepth","rActive","rDot","ghostR","partR","partRDepth","nodeR","nodeRDepth"))
        base[k]?.let { out[k] = it*size }
    return out
}
private class Tuned(val mode: String, val speed: Double, val size: Double, val options: Options)
private val tuned = java.util.concurrent.ConcurrentHashMap<String,Tuned>()
/** The library is tuned for 64 and 20. The big agent view gets twice the dots on a 120 frame. */
private fun tune(state: String, size: Int) = tuned.getOrPut("$state$size") {
    val (mode,big,small) = states.getValue(state)
    val preset = if (size==20) small else big
    val count = if (size==120) preset.count*(if (preset.count<1) 1.9 else 1.2) else preset.count
    Tuned(mode,preset.speed,size.toDouble(),scaled(profiles.getValue(mode),count,preset.size)+preset.extra)
}
/** Fills [out] with [state] at [t] seconds. [size] is 20, 64 or 120, and the frame is that many units wide. */
fun orbFrame(state: String, size: Int, t: Double, out: OrbFrame) {
    val s = tune(state,size)
    val time = t*s.speed
    out.clear()
    out.smallest = s.options["rMin"] ?: 0.3
    when (s.mode) {
        "globe" -> out.globe(s.size,time,s.options)
        "orbits" -> out.orbits(s.size,time,s.options)
        "rubik" -> out.rubik(s.size,time,s.options)
        "wave" -> out.wave(s.size,time,s.options)
        "web" -> out.web(s.size,time,s.options)
        "braid" -> out.braid(s.size,time,s.options)
        "morph" -> out.morph(s.size,time,s.options)
        else -> out.ribbon(s.size,time,s.options)
    }
}
/** Which orb fits what an agent is doing. `done` and `failed` are drawn by the caller. */
fun orbFor(state: String?, doing: String? = null, subagents: Long = 0) = when (state) {
    "needs" -> "listening"
    "work" -> when (doing) {
        "read","search" -> "searching"
        "edit" -> "composing"
        "run" -> "solving"
        else -> if (subagents>0) "weaving" else "working"
    }
    "done","failed" -> state
    else -> "breathing"
}
fun Obj?.orb() = orbFor(str("state"),str("doing"),long("subagents") ?: 0)
