package dev.tandem.app

import android.os.Bundle
import android.os.Looper
import android.speech.SpeechRecognizer
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowSpeechRecognizer

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[35])
class DictationTest {
    @Test fun cancelDropsPartialAndLateResults() {
        ShadowSpeechRecognizer.setIsOnDeviceRecognitionAvailable(true)
        val heard = mutableListOf<String>()
        val ear = Dictation(RuntimeEnvironment.getApplication()) { heard.add(it) }
        fun start(): ShadowSpeechRecognizer {
            ear.start()
            shadowOf(Looper.getMainLooper()).idle()
            return shadowOf(ShadowSpeechRecognizer.getLatestSpeechRecognizer())
        }
        val result = Bundle().apply {
            putStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION, arrayListOf("sample"))
        }
        val first = start()
        first.triggerOnReadyForSpeech(Bundle())
        first.triggerOnRmsChanged(5f)
        first.triggerOnPartialResults(result)
        assertTrue(ear.listening && ear.level > 0)
        assertEquals("sample",ear.partial)
        ear.stop()
        assertFalse(ear.listening)
        assertEquals("",ear.partial)
        val second = start()
        first.triggerOnResults(result)
        assertTrue(heard.isEmpty())
        second.triggerOnResults(result)
        assertEquals(listOf("sample"),heard)
        assertFalse(ear.listening)
        start().triggerOnError(SpeechRecognizer.ERROR_NETWORK)
        assertTrue(ear.problem.orEmpty().contains("internet"))
        assertEquals(1,heard.size)
    }
}
