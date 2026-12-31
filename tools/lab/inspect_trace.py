"""Read only the lab's Ethernet taps. Never open an interface on the workstation."""

import http.client
import json
import os
import subprocess as sp


def health(port, report=None):
    c = http.client.HTTPConnection("127.0.0.1", port, timeout=4)
    try:
        c.putrequest("GET", "/v1/health", skip_accept_encoding=True)
        c.putheader("Connection", "close")
        c.endheaders()
        res = c.getresponse()
        data = res.read()
        if res.status != 200 or json.loads(data) != {"ok": True, "protocol": 1}:
            raise RuntimeError("Unexpected response to health probe")
        if report:
            # Only an unauthenticated health probe is exported for HTTP tooling.
            (report / "health-request.http").write_bytes(
                f"GET /v1/health HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nConnection: close\r\n\r\n".encode()
            )
            headers = "".join(
                f"{k}: {v}\r\n"
                for k, v in res.getheaders()
                if k.lower() in ("content-type", "content-length", "connection", "date")
            )
            (report / "health-response.http").write_bytes(
                ("HTTP/1.1 200 OK\r\n" + headers + "\r\n").encode() + data
            )
        return True
    except (OSError, http.client.HTTPException):
        return False
    finally:
        c.close()


def inspect(report, tools):
    env = os.environ.copy()
    env["LD_LIBRARY_PATH"] = str(tools / "lib")

    def tshark(*args):
        return sp.run(["tshark", *args], check=True, stdout=sp.PIPE, env=env, text=True).stdout

    summary = {"analyzer": tshark("-v").splitlines()[0], "nodes": {}}
    for i in (1, 2, 3):
        capture = report / f"node-{i}.pcap"
        raw = capture.read_bytes()
        if any(
            value in raw
            for value in [
                b"TANDEM_LAB_SENTINEL",
                b"HelloFromPhone",
                b"LabReady",
                b"WelcomeBack",
                b"Bearer ",
            ]
        ):
            raise RuntimeError("Found cleartext on lab underlay")
        table = tshark(
            "-n",
            "-r",
            str(capture),
            "-T",
            "fields",
            "-e",
            "frame.number",
            "-e",
            "ip.src",
            "-e",
            "ip.dst",
            "-e",
            "udp.port",
            "-e",
            "wg.type",
            "-e",
            "tcp.port",
            "-e",
            "_ws.col.Protocol",
        )
        rows = [row.split("\t") for row in table.splitlines()]
        traffic = [row for row in rows if row[4] == "4"]
        if not traffic or not any(row[4] == "1" for row in rows):
            raise RuntimeError(f"Incomplete WireGuard capture on guest {i}")
        if any(row[5] or (row[3] and set(row[3].split(",")) != {"51820"}) for row in rows):
            raise RuntimeError(f"Unexpected transport on guest {i}")
        allowed = {"192.0.2.1", "192.0.2.2", "192.0.2.3"}
        if any(row[6] not in {"WireGuard", "ARP", "ICMPv6"} for row in rows):
            raise RuntimeError("Unexpected protocol on private Ethernet")
        if {r[j] for r in traffic for j in (1, 2)} != allowed:
            raise RuntimeError("Unexpected or missing WireGuard endpoint")
        summary["nodes"][i] = {
            "frames": len(rows),
            "wireguard_data": len(traffic),
            "protocols": sorted({row[6] for row in rows}),
            "bytes": len(raw),
        }
    (report / "wireshark.json").write_text(json.dumps(summary, indent=2) + "\n")
    print("PASS Wireshark decoded WireGuard on all three virtual NICs, no plaintext TCP or test markers")
