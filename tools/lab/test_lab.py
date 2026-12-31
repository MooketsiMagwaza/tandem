"""Small harness tests. Only the loopback adapter is needed."""

import http.client
import json
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlsplit
from zipfile import ZipFile

from inspect_trace import inspect
from phones import Phone
from replay import LOCAL, ROUTE, replay
from report import render


class ProbeReceiver(BaseHTTPRequestHandler):
    """Accept one request for our local health fixture only."""

    def do_GET(self):
        uri = urlsplit(self.path)
        self.server.request_line = self.requestline
        if uri.hostname != LOCAL or uri.path != ROUTE or self.headers.get("Authorization"):
            self.send_error(400)
            return
        upstream = http.client.HTTPConnection(LOCAL, uri.port, timeout=4)
        try:
            upstream.request("GET", ROUTE)
            response = upstream.getresponse()
            self.send_response(response.status)
            self.end_headers()
            self.wfile.write(response.read())
        finally:
            upstream.close()

    def log_message(self, *_):
        pass


class LabTests(unittest.TestCase):
    def test_install_retries_package_service_only(self):
        phone = Phone(None, "test-avd")
        broken = RuntimeError("cmd: Failure calling service package: Broken pipe (32)")
        with (
            patch.object(phone, "call", side_effect=[broken, "Success"]) as install,
            patch("phones.time.sleep") as sleep,
        ):
            phone.install("test.apk")
            self.assertEqual(install.call_count, 2)
            sleep.assert_called_once()
        with patch.object(phone, "call", side_effect=RuntimeError("INSTALL_FAILED_INVALID_APK")) as install:
            with self.assertRaisesRegex(RuntimeError, "INVALID_APK"):
                phone.install("test.apk")
            install.assert_called_once()
        with patch.object(phone, "call", side_effect=broken) as install, patch("phones.time.sleep"):
            with self.assertRaisesRegex(RuntimeError, "Broken pipe"):
                phone.install("test.apk")
            self.assertEqual(install.call_count, 3)

    def test_slow_android_system_ui(self):
        phone = Phone(None, "test-avd")
        stalled = [("System UI isn't responding", 1, 2), ("Wait", 3, 4)]
        ready = [("Pairing code", 5, 6)]
        with (
            patch.object(phone, "tree", side_effect=[stalled, ready, stalled, stalled]),
            patch.object(phone, "shell") as shell,
            patch("phones.time.sleep"),
            patch("builtins.print"),
        ):
            self.assertEqual(phone.find("Pairing code"), ready[0])
            shell.assert_called_once_with("input tap 3 4")
            with self.assertRaisesRegex(RuntimeError, "did not recover"):
                phone.find("Pairing code")
            self.assertEqual(shell.call_count, 2)

    def test_never_tap_wait_for_tandem(self):
        phone = Phone(None, "test-avd")
        stalled = [("Tandem isn't responding", 1, 2), ("Wait", 3, 4)]
        with (
            patch.object(phone, "tree", return_value=stalled),
            patch.object(phone, "shell") as shell,
            patch("phones.time.monotonic", side_effect=[0, 1, 91]),
            patch("phones.time.sleep"),
        ):
            with self.assertRaises(TimeoutError):
                phone.find("Pairing code")
            shell.assert_not_called()

    def test_http_history_format(self):
        with HTTPServer((LOCAL, 0), ProbeReceiver) as proxy:
            proxy.timeout = 4
            thread = threading.Thread(target=proxy.handle_request)
            thread.start()
            try:
                with patch("builtins.print"):
                    replay(proxy.server_port)
            finally:
                thread.join()
            self.assertRegex(proxy.request_line, r"^GET http://127\.0\.0\.1:\d+/v1/health HTTP/1\.1$")

    def test_archive_contents(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp)
            roles = {}
            for role in ["Headless", "Desktop"]:
                binary = path / role / "tandemd"
                binary.parent.mkdir()
                binary.write_text(role)
                roles[role] = binary
            (path / "private.conf").write_text("never export")
            names = {
                "checks.json",
                "health-request.http",
                "health-response.http",
                "node-1.pcap",
                "node-2.pcap",
                "node-3.pcap",
            }
            for name in names:
                (path / name).touch()
            (path / "wireshark.json").write_text(json.dumps({"analyzer": "test", "nodes": {}}))
            with patch("builtins.print"):
                render(path, ["Test <label>"], 0, roles)
            with ZipFile(path / "evidence.zip") as archive:
                expected = names | {"wireshark.json", "index.html", "result.json"}
                self.assertEqual(set(archive.namelist()), expected)
                self.assertIn(b"Test &lt;label&gt;", archive.read("index.html"))
                builds = json.loads(archive.read("result.json"))["sha256"]
                self.assertEqual(len(set(builds.values())), 2)

    def test_capture_rejects_cleartext(self):
        with tempfile.TemporaryDirectory() as tmp, patch("inspect_trace.sp.run") as command:
            command.return_value.stdout = "Mock analyzer"
            path = Path(tmp)
            (path / "node-1.pcap").write_bytes(b"test LabReady")
            with self.assertRaisesRegex(RuntimeError, "cleartext"):
                inspect(path, path)

    def test_capture_rejects_unexpected_transport(self):
        with tempfile.TemporaryDirectory() as tmp, patch("inspect_trace.sp.run") as command:
            path = Path(tmp)
            (path / "node-1.pcap").touch()
            command.return_value.stdout = (
                "1\t192.0.2.1\t192.0.2.2\t51820\t1\t\tWireGuard\n"
                "2\t192.0.2.2\t192.0.2.1\t51820\t4\t\tWireGuard\n"
                "3\t192.0.2.3\t192.0.2.1\t\t\t8737\tTCP\n"
            )
            with self.assertRaisesRegex(RuntimeError, "transport"):
                inspect(path, path)


if __name__ == "__main__":
    unittest.main()
