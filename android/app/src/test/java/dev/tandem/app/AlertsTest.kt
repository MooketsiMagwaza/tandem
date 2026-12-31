package dev.tandem.app

import android.app.Notification
import android.app.NotificationManager
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk=[35])
class AlertsTest {
    private val app get() = RuntimeEnvironment.getApplication() as Tandem
    private val manager get() = app.sys<NotificationManager>()
    private fun agent(state: String) = listOf(requireNotNull(parse("""{"id":"agent-a","state":"$state","title":"Build"}""")))

    @Test fun finishedAlertSurvivesTheNextSnapshot() {
        app.toggle("Agent finished",true)
        val signals = app.signals
        signals.agents(null,agent("work"))
        signals.agents(agent("work"),agent("done"))
        signals.agents(agent("done"),agent("done"))
        val note = manager.activeNotifications.single { it.tag=="agent-a" }.notification
        assertEquals("Agent finished",note.extras.getString(Notification.EXTRA_TEXT))
        assertTrue(note.flags and Notification.FLAG_ONLY_ALERT_ONCE != 0)
        assertNull(note.vibrate)
        assertNull(note.sound)
        assertEquals(Notification.GROUP_ALERT_SUMMARY,note.groupAlertBehavior)
    }
    @Test fun routineEventsAndMasterSwitch() {
        val signals = app.signals
        signals.agents(agent("work"),agent("done"))
        assertFalse(defaultAlert("Laptop unreachable"))
        assertTrue(manager.activeNotifications.isEmpty())
        app.toggle("alerts_enabled",false)
        signals.agents(agent("done"),agent("needs"))
        assertTrue(manager.activeNotifications.isEmpty())
    }
    @Test fun resolvedRequestLeavesTheShade() {
        val signals = app.signals
        signals.agents(null,agent("needs"))
        signals.agents(agent("needs"),agent("needs"))
        assertEquals(1,manager.activeNotifications.size)
        signals.agents(agent("needs"),agent("work"))
        assertTrue(manager.activeNotifications.isEmpty())
    }
    @Test fun soundRequiresConsentAndIsRateLimited() {
        val sound = AlertSounds()
        assertFalse(sound.allow(false,false,0))
        assertFalse(sound.allow(true,true,0))
        assertTrue(sound.allow(true,false,0))
        assertFalse(sound.allow(true,false,59999))
        assertTrue(sound.allow(true,false,60000))
    }
}
