package dev.tandem.app

import org.junit.Assert.*
import org.junit.Test

class VoiceShortcutTest {
    @Test fun onlyStandaloneVoiceOpensTheMicrophone() {
        val keys = VoiceShortcut()
        for (line in listOf("btop","codex","claude","echo /voice","/voice more","/voice")) {
            assertFalse(keys.consume(line.toByteArray()))
            assertEquals(line == "/voice",keys.consume(byteArrayOf(13)))
        }
        assertFalse(keys.consume("/voice\rwhoami\r".toByteArray()))
        keys.reset()
        assertFalse(keys.consume("/Voice".toByteArray()))
        assertTrue(keys.consume(byteArrayOf(13)))
    }
}
