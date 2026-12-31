package dev.tandem.app

import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.provider.Settings

/** What Android exposes to this app. An address is a hint, never an identity check. */
internal enum class VpnStatus(val label: String, val hint: String) {
    UNKNOWN("VPN status unavailable","Check Tailscale on both devices."),
    NO_NETWORK("No active network","Connect this phone to Wi-Fi or mobile data."),
    OFF("No VPN for Tandem","Connect Tailscale and include Tandem in the VPN."),
    OTHER("VPN active · Tailscale unconfirmed","Check that this phone is using Tailscale."),
    TAIL("VPN active · Tailscale address detected","Check that the host and its Tailscale connection are online."),
    LOCAL("Local connection","Check the local Tandem service.")
}

internal fun vpnStatus(vpn: Boolean, addresses: List<String>): VpnStatus = when {
    !vpn -> VpnStatus.OFF
    addresses.any { address ->
        val ip = address.substringBefore('%')
        (ip.startsWith("100.") || ':' in ip && ip!="::1" && ip!="0:0:0:0:0:0:0:1") && allowed(ip)
    } -> VpnStatus.TAIL
    else -> VpnStatus.OTHER
}

internal fun Tandem.connectionStatus(target: String? = host): VpnStatus {
    if (target=="localhost" || target?.startsWith("127.")==true || target=="::1" || target=="0:0:0:0:0:0:0:1")
        return VpnStatus.LOCAL
    return vpn
}

internal fun Context.readVpn(): VpnStatus = runCatching {
    val cm = sys<ConnectivityManager>()
    val network = cm.activeNetwork ?: return VpnStatus.NO_NETWORK
    val caps = cm.getNetworkCapabilities(network) ?: return VpnStatus.UNKNOWN
    val addresses = cm.getLinkProperties(network)?.linkAddresses.orEmpty().mapNotNull { it.address.hostAddress }
    vpnStatus(caps.hasTransport(NetworkCapabilities.TRANSPORT_VPN),addresses)
}.getOrDefault(VpnStatus.UNKNOWN)

internal fun Tandem.openVpn() {
    val intent = packageManager.getLaunchIntentForPackage("com.tailscale.ipn")
    runCatching { startActivity((intent ?: Intent(Settings.ACTION_VPN_SETTINGS)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        .onFailure { say("Open Tailscale in your VPN settings") }
}
