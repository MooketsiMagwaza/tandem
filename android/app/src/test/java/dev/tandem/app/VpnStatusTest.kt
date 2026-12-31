package dev.tandem.app

import org.junit.Test
import org.junit.Assert.assertEquals

class VpnStatusTest {
    @Test fun requiresVpnTransport() {
        assertEquals(VpnStatus.OFF,vpnStatus(false,listOf("100.65.4.1")))
        assertEquals(VpnStatus.OTHER,vpnStatus(true,listOf("10.1.2.3","::1","100.128.0.1")))
        assertEquals(VpnStatus.OTHER,vpnStatus(true,emptyList()))
    }
    @Test fun recognizesTailnetAddressRanges() {
        assertEquals(VpnStatus.TAIL,vpnStatus(true,listOf("100.64.0.1")))
        assertEquals(VpnStatus.TAIL,vpnStatus(true,listOf("fe80::1%tun0","fd7a:115c:a1e0::1")))
    }
}
