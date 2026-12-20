package dev.tandem.app

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.*

class MotionTest {
    /** The port must draw what the original JavaScript draws, for every state, size and several moments. */
    @Test fun orbsMatchTheOriginal() {
        val rows = javaClass.getResource("/orbs.txt")!!.readText().lines().filter { it.isNotBlank() && it[0]!='#' }
        assertEquals(108,rows.size)
        val frame = OrbFrame()
        for (row in rows) {
            val f = row.split(' ')
            orbFrame(f[0],f[1].toInt(),f[2].toDouble(),frame)
            val sum = DoubleArray(9)
            sum[0] = frame.count.toDouble()
            for (i in 0 until frame.count) {
                val x = frame.dots[i*4].toDouble()
                val y = frame.dots[i*4+1].toDouble()
                val a = frame.dots[i*4+3].toDouble()
                sum[1] += x
                sum[2] += y
                sum[3] += frame.dots[i*4+2]
                sum[4] += a
                sum[5] += x*y*a
            }
            sum[6] = frame.edges.toDouble()
            for (i in 0 until frame.edges) {
                sum[7] += (0..3).sumOf { frame.lines[i*6+it].toDouble() }
                sum[8] += frame.lines[i*6+4]
            }
            for (k in 0..8) {
                val want = f[3+k].toDouble()
                assertEquals("${f[0]} ${f[1]} at ${f[2]}, value $k",want,sum[k],0.01+abs(want)*2e-5)
            }
        }
    }
    @Test fun everyAgentHasAnOrb() {
        assertEquals("composing",orbFor("work","edit"))
        assertEquals("weaving",orbFor("work",null,2))
        assertEquals("working",orbFor("work","new kind"))
        assertEquals("breathing",orbFor(null))
        for (s in listOf("needs","work","idle")) for (d in listOf("read","search","edit","run","plan","other",null))
            assertTrue(orbFor(s,d) in orbNames)
    }
    private fun Fluid.far(): Float {
        var far = 0f
        for (x in 0..53) for (y in 0..39) {
            at(x+0.5f,y+0.5f)
            assertTrue(shiftX.isFinite() && shiftY.isFinite())
            far = max(far,hypot(shiftX,shiftY))
        }
        return far
    }
    @Test fun aPressPartsTheDotsAndTheyFlowHome() {
        val f = Fluid()
        assertFalse(f.awake)
        f.press(1,20f,20f)
        repeat(30) { f.advance(1/60f) }
        assertTrue("moved ${f.far()}",f.far()>1.2f)
        f.release(1)
        repeat(300) { f.advance(1/60f) }
        assertFalse("still awake after five seconds",f.awake)
        assertEquals(0f,f.far(),0f)
    }
    @Test fun wildDraggingStaysBounded() {
        val f = Fluid()
        val r = kotlin.random.Random(3)
        for (id in 0..4) f.press(id,r.nextFloat()*54,r.nextFloat()*40)
        repeat(400) {
            for (id in 0..4) f.move(id,r.nextFloat()*54,r.nextFloat()*40)
            f.advance(if (it%7==0) 3f else 1/120f)
            assertTrue(f.far()<=6.01f)
        }
    }
}
