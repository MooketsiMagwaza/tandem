package dev.tandem.app

import kotlin.math.*

/**
 * The current under the big display. A coarse velocity grid is stirred by fingers, kept nearly
 * incompressible so wakes curl, and carries a displacement field that springs home. Units are dots.
 * It only moves dots around their place and never changes which are lit. Same numbers as the desktop's fluid.mjs.
 */
class Fluid(private val nx: Int = 26, private val ny: Int = 18) {
    private class Hand(var x: Float, var y: Float) {
        var vx = 0f
        var vy = 0f
        var lastX = x
        var lastY = y
        var grip = 0f
        var spin = 0f
        var gone = false
    }
    private val n = nx*ny
    private val vx = FloatArray(n)
    private val vy = FloatArray(n)
    private val tx = FloatArray(n)
    private val ty = FloatArray(n)
    private val dx = FloatArray(n)
    private val dy = FloatArray(n)
    private val wx = FloatArray(n)
    private val wy = FloatArray(n)
    private val ox = FloatArray(n)
    private val oy = FloatArray(n)
    private val div = FloatArray(n)
    private var p = FloatArray(n)
    private var q = FloatArray(n)
    private val hands = LinkedHashMap<Int,Hand>()
    private var hx = 1f
    private var hy = 1f
    private var rest = 0f
    var awake = false
        private set
    /** The displacement found by the last [at]. */
    var shiftX = 0f
        private set
    var shiftY = 0f
        private set

    init { size(54,40) }
    fun size(cols: Int, rows: Int) {
        hx = cols/(nx-1f)
        hy = rows/(ny-1f)
    }
    fun press(id: Int, x: Float, y: Float) {
        hands[id] = Hand(x,y)
        awake = true
    }
    fun move(id: Int, x: Float, y: Float) {
        val h = hands[id] ?: return
        h.x = x
        h.y = y
    }
    fun release(id: Int) { hands[id]?.gone = true }
    fun releaseAll() = hands.values.forEach { it.gone = true }

    fun advance(seconds: Float) {
        if (!awake) return
        val dt = min(seconds,0.05f)
        if (dt>0) for (h in hands.values) {
            val k = 1-exp(-dt*30)
            h.vx += (((h.x-h.lastX)/dt).coerceIn(-FAST,FAST)-h.vx)*k
            h.vy += (((h.y-h.lastY)/dt).coerceIn(-FAST,FAST)-h.vy)*k
            h.lastX = h.x
            h.lastY = h.y
        }
        rest += dt
        while (rest>=STEP && awake) {
            rest -= STEP
            step()
        }
    }
    private fun step() {
        dx.copyInto(ox)
        dy.copyInto(oy)
        val each = hands.values.iterator()
        while (each.hasNext()) {
            val h = each.next()
            h.grip += ((if (h.gone) 0f else 1f)-h.grip)*0.09f
            if (h.gone && h.grip<0.02f) each.remove()
        }
        var energy = if (hands.isEmpty()) 0f else 1f
        stir()
        project()
        for (j in 0 until ny) for (c in 0 until nx) {
            val i = j*nx+c
            // A press parts the dots: it moves the place they spring to.
            var goalX = 0f
            var goalY = 0f
            for (h in hands.values) {
                val x = c*hx-h.x
                val y = j*hy-h.y
                val d = hypot(x,y)+0.8f
                val g = PUSH*h.grip*exp(-(d*d)/(2.6f*REACH*REACH))
                goalX += x/d*g
                goalY += y/d*g
            }
            // Under a press the spring is stiffer, so the dots part at once and still flow back slowly.
            val stiff = if (goalX*goalX+goalY*goalY>0.04f) STIFF*4 else STIFF
            wx[i] += (stiff*(goalX-dx[i])-DAMP*wx[i]+CARRY*vx[i]*0.55f)*STEP
            wy[i] += (stiff*(goalY-dy[i])-DAMP*wy[i]+CARRY*vy[i]*0.55f)*STEP
            dx[i] += wx[i]*STEP
            dy[i] += wy[i]*STEP
            val far = hypot(dx[i],dy[i])
            if (far>FAR) {
                dx[i] *= FAR/far
                dy[i] *= FAR/far
                wx[i] *= 0.8f
                wy[i] *= 0.8f
            }
            energy = max(energy,max(far,max(abs(wx[i]),abs(wy[i]))*0.2f))
        }
        if (energy<0.02f) stop()
    }
    /** Carries the current along itself, then lets every finger drag and turn it. */
    private fun stir() {
        val fade = exp(-FADE*STEP)
        for (j in 0 until ny) for (c in 0 until nx) {
            val i = j*nx+c
            val gx = (c-vx[i]*STEP/hx).coerceIn(0f,nx-1.001f)
            val gy = (j-vy[i]*STEP/hy).coerceIn(0f,ny-1.001f)
            val a = gx.toInt()
            val b = gy.toInt()
            val u = gx-a
            val v = gy-b
            val k = b*nx+a
            tx[i] = ((vx[k]*(1-u)+vx[k+1]*u)*(1-v)+(vx[k+nx]*(1-u)+vx[k+nx+1]*u)*v)*fade
            ty[i] = ((vy[k]*(1-u)+vy[k+1]*u)*(1-v)+(vy[k+nx]*(1-u)+vy[k+nx+1]*u)*v)*fade
            for (h in hands.values) {
                if (h.gone) continue
                val x = c*hx-h.x
                val y = j*hy-h.y
                val g = exp(-(x*x+y*y)/(2*REACH*REACH))
                if (g<0.01f) continue
                if (h.spin==0f) h.spin = if (h.vx<0) -1f else 1f
                val turn = h.spin*1.6f
                val pull = min(1f,14*STEP)*g
                tx[i] += (h.vx-y*turn-tx[i])*pull
                ty[i] += (h.vy+x*turn-ty[i])*pull
            }
        }
    }
    /** Removes most of the divergence, which is what makes a wake curl instead of pile up. */
    private fun project() {
        for (j in 1 until ny-1) for (c in 1 until nx-1) {
            val i = j*nx+c
            div[i] = (tx[i+1]-tx[i-1])/(2*hx)+(ty[i+nx]-ty[i-nx])/(2*hy)
        }
        val ax = 1/(hx*hx)
        val ay = 1/(hy*hy)
        val m = 1/(2*(ax+ay))
        p.fill(0f)
        q.fill(0f)
        repeat(8) {
            for (j in 1 until ny-1) for (c in 1 until nx-1) {
                val i = j*nx+c
                q[i] = ((p[i-1]+p[i+1])*ax+(p[i-nx]+p[i+nx])*ay-div[i])*m
            }
            val swap = p
            p = q
            q = swap
        }
        for (j in 0 until ny) for (c in 0 until nx) {
            val i = j*nx+c
            val edge = j==0 || c==0 || j==ny-1 || c==nx-1
            vx[i] = if (edge) tx[i]*0.9f else tx[i]-(p[i+1]-p[i-1])/(2*hx)
            vy[i] = if (edge) ty[i]*0.9f else ty[i]-(p[i+nx]-p[i-nx])/(2*hy)
        }
    }
    fun stop() {
        for (a in arrayOf(vx,vy,dx,dy,wx,wy,ox,oy)) a.fill(0f)
        hands.clear()
        awake = false
        rest = 0f
    }
    /** Displacement at a dot, blended between the last two steps. Read it from [shiftX] and [shiftY]. */
    fun at(x: Float, y: Float) {
        val f = rest/STEP
        val e = 1-f
        val gx = (x/hx).coerceIn(0f,nx-1.001f)
        val gy = (y/hy).coerceIn(0f,ny-1.001f)
        val a = gx.toInt()
        val b = gy.toInt()
        val u = gx-a
        val v = gy-b
        val k = b*nx+a
        val w0 = (1-u)*(1-v)
        val w1 = u*(1-v)
        val w2 = (1-u)*v
        val w3 = u*v
        shiftX = (dx[k]*f+ox[k]*e)*w0+(dx[k+1]*f+ox[k+1]*e)*w1+(dx[k+nx]*f+ox[k+nx]*e)*w2+(dx[k+nx+1]*f+ox[k+nx+1]*e)*w3
        shiftY = (dy[k]*f+oy[k]*e)*w0+(dy[k+1]*f+oy[k+1]*e)*w1+(dy[k+nx]*f+oy[k+nx]*e)*w2+(dy[k+nx+1]*f+oy[k+nx+1]*e)*w3
    }
    private companion object {
        const val STEP = 1/120f
        const val STIFF = 34f // spring home: about 0.93 Hz
        const val DAMP = 6.4f // under-damped, settles in about 1.2 s with one small overshoot
        const val CARRY = 23f // how strongly the current drags the dots
        const val FADE = 2.6f // how fast the current dies
        const val REACH = 5.5f // radius of a press
        const val PUSH = 3.3f // how far a press parts the dots
        const val FAST = 90f // fastest current, dots per second
        const val FAR = 6f // furthest a dot may stray
    }
}
