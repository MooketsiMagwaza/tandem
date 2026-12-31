"""Fresh, headless AOSP guests. The only Tandem path from each one is its own VPN gateway."""

import os
import re
import shutil
import subprocess as sp
import time
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
APP = "dev.tandem.app"


class Phones:
    def __init__(self, work, stack):
        self.work, self.stack = work, stack
        sdk = ROOT / ".vms/android/sdk"
        if not sdk.is_dir():
            sdk = os.environ.get("ANDROID_SDK_ROOT") or os.environ.get("ANDROID_HOME") or sdk
        self.sdk = Path(os.environ.get("LAB_SDK", sdk)).resolve()
        adb = self.sdk / "platform-tools/adb"
        if not adb.is_file():
            adb = Path.home() / ".local/share/android-sdk/platform-tools/adb"
        self.adb = os.environ.get("LAB_ADB") or shutil.which("adb") or str(adb)
        if os.environ.get("LAB_APK"):
            self.apk = Path(os.environ["LAB_APK"])
        else:
            version = sp.check_output(["node", ROOT / "tools/version.mjs"], text=True).strip()
            self.apk = ROOT / "dist/candidate" / f"tandem-{version}-universal.apk"
        for path in (
            self.sdk / "emulator/emulator",
            self.sdk / "system-images/android-36/default/x86_64/system.img",
            Path(self.adb),
            self.apk,
        ):
            if not path.is_file():
                raise RuntimeError(f"Missing {path}")
        self.env = {
            k: str(v)
            for k, v in {
                "HOME": work,
                "ANDROID_HOME": self.sdk,
                "ANDROID_SDK_ROOT": self.sdk,
                "ANDROID_AVD_HOME": work,
                "ANDROID_USER_HOME": work / ".android",
                "TMPDIR": work,
                "XDG_RUNTIME_DIR": work,
                "PATH": os.environ["PATH"],
                "LIBGL_ALWAYS_SOFTWARE": 1,
                "LANG": "C.UTF-8",
            }.items()
        }
        self.call("start-server")
        stack.callback(self.close)

    def call(self, *args, timeout=20, check=True, data=None):
        result = sp.run(
            [self.adb, *args], input=data, env=self.env, capture_output=True, timeout=timeout, check=False
        )
        if check and result.returncode:
            raise RuntimeError("ADB failed: " + result.stderr.decode(errors="replace")[:200])
        return result.stdout.decode(errors="replace").strip()

    def close(self):
        self.call("kill-server", check=False)

    def boot(self, n):
        avd = self.work / f"phone{n}.avd"
        avd.mkdir()
        (self.work / f"phone{n}.ini").write_text(
            f"avd.ini.encoding=UTF-8\npath={avd}\ntarget=android-36\n"
        )
        (avd / "config.ini").write_text(f"""AvdId=phone{n}
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.lcd.density=240
hw.lcd.width=540
hw.lcd.height=1320
hw.ramSize=1024
hw.keyboard=yes
hw.gpu.enabled=yes
hw.camera.back=emulated
hw.camera.front=none
hw.gps=no
hw.audioInput=no
hw.audioOutput=no
disk.dataPartition.size=2147483648
image.sysdir.1=system-images/android-36/default/x86_64/
tag.id=default
""")
        port = str(5570 + n * 2)
        log = self.work / f"phone{n}.log"
        with log.open("wb") as out:
            em = sp.Popen(
                [
                    "nice",
                    self.sdk / "emulator/emulator",
                    "-avd",
                    f"phone{n}",
                    "-no-window",
                    "-no-audio",
                    "-no-snapshot",
                    "-no-boot-anim",
                    "-no-metrics",
                    "-gpu",
                    "swangle",
                    "-port",
                    port,
                    "-accel",
                    "on",
                    "-memory",
                    "1024",
                    "-cores",
                    "2",
                    "-no-skin",
                ],
                env=self.env,
                cwd=self.work,
                stdout=out,
                stderr=sp.STDOUT,
            )
        self.stack.callback(self.stop, em)
        phone = Phone(self, "emulator-" + port)
        start = time.monotonic()
        while time.monotonic() - start < 600:
            if em.poll() is not None:
                break
            try:
                if phone.call("shell", "getprop", "sys.boot_completed", check=False, timeout=5) == "1":
                    break
            except sp.TimeoutExpired:
                pass
            time.sleep(2)
        else:
            raise TimeoutError(f"Android {n} did not boot")
        if em.poll() is not None:
            raise RuntimeError("Android boot failed: " + log.read_text(errors="replace")[-900:])
        print(f"Android {n} booted in {time.monotonic() - start:.1f}s")
        phone.call("reverse", "tcp:8737", f"tcp:{18101 + n}")
        phone.shell("input keyevent 82; settings put system screen_off_timeout 1800000")
        for key in ("animator_duration_scale", "window_animation_scale", "transition_animation_scale"):
            phone.shell(f"settings put global {key} 0")
        phone.install(self.apk)
        phone.shell("pm grant dev.tandem.app android.permission.POST_NOTIFICATIONS")
        if n == 1:
            phone.shell("pm grant dev.tandem.app android.permission.CAMERA")
        phone.launch()
        phone.find("Pairing code")
        if n == 1:
            phone.tap("Scan QR")
            phone.find("Camera preview for a Tandem pairing code")
            # Read accessible layout bounds only. The camera screen blocks screenshots.
            raw = phone.call("exec-out", "uiautomator", "dump", "/dev/tty", timeout=25)
            tree = ET.fromstring(raw[raw.index("<?xml"):raw.index("</hierarchy>") + 12])
            box = tree.find(".//node[@content-desc='Camera preview for a Tandem pairing code']")
            if box is None:
                raise RuntimeError("Scanner closed unexpectedly")
            left, top, right, bottom = map(int, re.findall(r"\d+", box.get("bounds")))
            if abs(right - left - (bottom - top)) > 1 or not (0 < left < right < 540 and 0 < top < bottom < 1320):
                raise RuntimeError(f"Scanner must be an inset square, got {box.get('bounds')}")
            print("PASS inline Android scanner", box.get("bounds"))
            phone.tap("Close")
            phone.find("Pairing code")
        return phone

    @staticmethod
    def stop(proc):
        if proc.poll() is None:
            proc.terminate()
            try:
                proc.wait(8)
            except sp.TimeoutExpired:
                proc.kill()
                proc.wait()


class Phone:
    def __init__(self, suite, serial):
        self.suite, self.serial = suite, serial
        self.system_waits = 0

    def call(self, *args, **kw):
        return self.suite.call("-s", self.serial, *args, **kw)

    def shell(self, cmd):
        return self.call("shell", cmd, timeout=40)

    def install(self, apk):
        # A busy AVD can report boot completion before Package Manager is stable.
        for attempt in range(3):
            try:
                result = self.call("install", "-r", "--no-streaming", str(apk), timeout=180)
            except RuntimeError as error:
                if attempt == 2 or not any(s in str(error) for s in (
                    "Broken pipe", "Can't find service: package", "Failure calling service package"
                )):
                    raise
                time.sleep(5)
                continue
            if "Success" not in result:
                raise RuntimeError("APK install failed: " + result[:160])
            return

    def launch(self, messages=False):
        action = f"-a {APP}.FILES" if messages else ""
        self.shell(f"am start -W {action} -n {APP}/.MainActivity")

    def tree(self):
        raw = self.call("exec-out", "uiautomator", "dump", "/dev/tty", check=False, timeout=25)
        pos = raw.find("<?xml")
        if pos < 0 or "</hierarchy>" not in raw:
            return []
        nodes = ET.fromstring(raw[pos : raw.index("</hierarchy>") + 12])
        items = []
        for node in nodes.iter("node"):
            b = [int(s) for s in re.findall(r"\d+", node.get("bounds", ""))]
            if len(b) != 4:
                continue
            for what in ["text", "content-desc"]:
                if node.get(what):
                    items.append((node.get(what), (b[0] + b[2]) // 2, (b[1] + b[3]) // 2))
        return items

    def find(self, text, prefix=False):
        end = time.monotonic() + 90
        while time.monotonic() < end:
            items = self.tree()
            # Slow AVD startup can stall the Android status bar. Never dismiss an app ANR.
            if any(label == "System UI isn't responding" for label, _, _ in items):
                button = next(((x, y) for label, x, y in items if label == "Wait"), None)
                if button and self.system_waits < 2:
                    self.system_waits += 1
                    print(f"{self.serial} waiting for Android System UI ({self.system_waits}/2)")
                    self.shell(f"input tap {button[0]} {button[1]}")
                    time.sleep(2)
                    continue
                raise RuntimeError(f"{self.serial} System UI did not recover")
            for label, x, y in items:
                if label == text or (prefix and label.startswith(text)):
                    return label, x, y
            time.sleep(0.5)
        safe = [s[:50] for s, _, _ in items if not re.search(r"[A-Z0-9]{4}-?[A-Z0-9]{4}|[•*]", s)]
        raise TimeoutError(f"{self.serial} expected {text}, found {safe[:16]}")

    def tap(self, label, prefix=False):
        text, x, y = self.find(label, prefix)
        self.shell(f"input tap {x} {y}")
        return text

    def type_text(self, text):
        if not re.fullmatch("[A-Za-z0-9.]+", text):
            raise ValueError("Unexpected test input")
        # Use stdin, never put the short-lived code on the host process command line.
        self.call("shell", data=f"input text {text}\ninput keyevent KEYCODE_ESCAPE\n".encode())

    def pair(self, code, limited=False):
        self.tap("Tailscale IP or .ts.net name")
        self.type_text("127.0.0.1")
        self.tap("Pairing code")
        self.type_text(code.replace("-", ""))
        self.shell("input swipe 480 1000 480 250 280")
        self.tap("Pair")
        time.sleep(3)
        if limited:
            self.find("Messages only", prefix=True)
        else:
            self.launch(messages=True)
            self.tap("Devices")
            self.tap("Join network")
        self.find("Connected")

    def message(self, text):
        items = self.tree()
        target = next((s for s, _, _ in items if " · Phone · " in s), None)
        if not target:
            raise RuntimeError("Missing Android recipient")
        self.tap(target)
        self.tap("Message or link")
        self.type_text(text)
        self.tap("Send to ", prefix=True)
        self.find("Sent to the network")
