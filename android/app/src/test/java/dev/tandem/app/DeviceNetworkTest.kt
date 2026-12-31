package dev.tandem.app

import org.junit.Test
import org.junit.Assert.*

class DeviceNetworkTest {
    private val sent=mutableListOf<Obj>()
    private val net=DeviceNetwork { sent.add(it) }
    private fun receive(raw: String) = net.receive(parse(raw)!!)
    private val roster="""{"event":"roster","me":{"id":"a","kind":"phone"},"peers":[{"id":"b","kind":"phone","name":"Pixel"},{"id":"c","kind":"pc","name":"Pixel"}]}"""
    @Test fun explicitRecipient() {
        net.open(true)
        receive(roster)
        net.choose(net.peers.first())
        net.draft="https://example.org"
        net.post()
        net.choose(net.peers.last())
        net.post()
        assertEquals(2,sent.size)
        assertEquals("b",sent.last().str("to"))
        receive("""{"event":"result","ok":true}""")
        assertEquals("",net.draft)
        assertEquals("https://example.org",net.notes.single().second)
        net.reset()
        assertTrue(net.notes.isEmpty())
        assertNull(net.selected)
    }
    @Test fun noSilentRetarget() {
        receive(roster)
        net.choose(net.peers.last())
        net.draft="🌍".repeat(1025)
        net.post()
        assertTrue(sent.isEmpty())
        net.draft="private"
        receive("""{"event":"roster","peers":[]}""")
        receive(roster)
        net.post()
        assertNull(net.selected)
        assertEquals("",net.draft)
        assertTrue(sent.isEmpty())
    }
}
