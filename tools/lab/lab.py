"""Disposable Linux VMs, a private Ethernet segment and a WireGuard overlay."""

import argparse
import contextlib
import json
import os
import re
import selectors
import shutil
import socket
import subprocess as sp
import tempfile
import threading
import time
from pathlib import Path

from inspect_trace import health, inspect
from report import render

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
OUT = ROOT / "build/lab"
NODES = (1, 2, 3)
TOOLS = Path(os.environ["LAB_TOOLS"])
KERNEL = Path(os.environ.get("LAB_KERNEL", "/usr/lib/modules/" + os.uname().release + "/vmlinuz"))


def run(*argv, **kwargs):
    return sp.run(argv, check=True, stdout=sp.PIPE, **kwargs).stdout


def binary(path, name, root):
    path = Path(path).resolve()
    shutil.copy2(path, root / "bin" / name)
    interpreter = re.search(rb"interpreter: (/[^\]]+)", run("readelf", "-l", path))
    if not interpreter:
        return
    for lib in [interpreter[1].decode(), *re.findall(r"(/[^\s]+) \(", run("ldd", path).decode())]:
        dest = root / lib.lstrip("/")
        dest.parent.mkdir(exist_ok=True, parents=True)
        dest.parent.chmod(0o755)
        dest.parent.parent.chmod(0o755)
        shutil.copy2(lib, dest)


def images(work, server, desktop):
    """A minimal initramfs per node. No host mounts, VM disks or persistent guest keys."""
    root = work / "root"
    for folder in ("bin", "proc", "dev", "sys", "modules", "etc", "home", "tmp"):
        (root / folder).mkdir(parents=True)
    for path in [root, *root.iterdir()]:
        path.chmod(0o755)
    (root / "etc/passwd").write_text(
        "root:x:0:0:root:/root:/bin/sh\ntester:x:1000:1000:test:/home/tester:/bin/sh\n"
    )
    (root / "etc/group").write_text("root:x:0:\ntester:x:1000:\n")
    (root / "etc/hosts").write_text("127.0.0.1 localhost\n")
    (root / "etc/nsswitch.conf").write_text("hosts: files\npasswd: files\ngroup: files\n")
    shutil.copy2(HERE / "init", root / "init")
    for name in ("busybox", "ip", "wg", "socat"):
        binary(shutil.which(name), name, root)
    mods = []
    for mod in ("virtio_pci", "virtio_net", "wireguard"):
        for line in (
            run("modprobe", "-S", KERNEL.parent.name, "--show-depends", mod).decode().splitlines()
        ):
            if line.startswith("insmod "):
                src = Path(line.split()[1])
                if src in mods:
                    continue
                dest = root / "modules" / f"{len(mods):02}.ko"
                mods.append(src)
                dest.write_bytes(run("zstd", "-dc", src) if src.suffix == ".zst" else src.read_bytes())
    private = {n: run("wg", "genkey").strip() for n in NODES}
    public = {n: run("wg", "pubkey", input=key + b"\n").decode().strip() for n, key in private.items()}
    for n in NODES:
        binary(desktop if n == 2 else server, "tandemd", root)
        (root / "number").write_text(str(n))
        config = f"[Interface]\nPrivateKey = {private[n].decode()}\nListenPort = 51820\n"
        for i in NODES:
            if n != i:
                config += (
                    f"[Peer]\nPublicKey = {public[i]}\nAllowedIPs = 100.64.18.{i}/32\n"
                    f"Endpoint = 192.0.2.{i}:51820\n"
                )
        (root / "private.conf").write_text(config)
        (root / "private.conf").chmod(0o600)
        files = "\0".join(str(p.relative_to(root)) for p in root.rglob("*")) + "\0"
        archive = work / f"{n}.cpio"
        with archive.open("wb") as out:
            sp.run(
                ["cpio", "--null", "-o", "-H", "newc", "--quiet"],
                input=files.encode(),
                stdout=out,
                cwd=root,
                check=True,
            )


class Guest:
    def __init__(self, n, work, report, stack):
        self.n = n
        self.incoming, outgoing = socket.socketpair()
        stack.callback(self.incoming.close)
        control = (
            f"user,id=ctrl,restrict=on,hostfwd=tcp:127.0.0.1:{18000 + n}-10.0.2.15:9879,"
            f"hostfwd=tcp:127.0.0.1:{18100 + n}-10.0.2.15:9880"
        )
        args = [
            "qemu-system-x86_64",
            "-nodefaults",
            "-no-reboot",
            "-display",
            "none",
            "-machine",
            "q35,accel=kvm",
            "-cpu",
            "host",
            "-smp",
            "1",
            "-m",
            "256",
            "-device",
            "virtio-rng-pci",
            "-serial",
            "stdio",
            "-monitor",
            "none",
            "-kernel",
            KERNEL,
            "-initrd",
            work / f"{n}.cpio",
            "-append",
            "console=ttyS0 loglevel=3 panic=-1 rdinit=/init net.ifnames=0",
            "-netdev",
            f"socket,id=lan,fd={outgoing.fileno()}",
            "-device",
            f"virtio-net-pci,netdev=lan,mac=52:54:00:11:00:0{n}",
            "-netdev",
            control,
            "-device",
            f"virtio-net-pci,netdev=ctrl,mac=52:54:00:22:00:0{n}",
            "-object",
            f"filter-dump,id=dump,netdev=lan,file={report}/node-{n}.pcap",
        ]
        with outgoing:
            self.vm = sp.Popen(
                args,
                stdin=sp.PIPE,
                stdout=sp.PIPE,
                stderr=sp.STDOUT,
                pass_fds=(outgoing.fileno(),),
                bufsize=0,
            )
        stack.callback(self.close)

    def line(self, prefix):
        # Never spool the serial console. READY includes a disposable local credential.
        with selectors.DefaultSelector() as poll:
            poll.register(self.vm.stdout, selectors.EVENT_READ)
            until = time.monotonic() + 45
            while time.monotonic() < until and poll.select(max(0, until - time.monotonic())):
                line = self.vm.stdout.readline().decode(errors="replace").strip()
                if line.startswith(prefix):
                    return line[len(prefix) :].strip()
                if self.vm.poll() is not None:
                    break
                if "Kernel panic" in line:
                    print(line)
                    break
                if line and "READY" not in line:
                    print(f"guest {self.n}: {line[:180]}")
        raise RuntimeError(f"guest {self.n} failed to report {prefix}")

    def command(self, word, prefix):
        self.vm.stdin.write(word.encode() + b"\n")
        return self.line(prefix)

    def close(self):
        if self.vm.poll() is None:
            self.vm.terminate()
            try:
                self.vm.wait(4)
            except sp.TimeoutExpired:
                self.vm.kill()
                self.vm.wait()


def segment(guests, done):
    """QEMU socket backends exchange length-prefixed Ethernet frames on inherited sockets."""
    with selectors.DefaultSelector() as poll:
        for g in guests:
            poll.register(g.incoming, selectors.EVENT_READ, bytearray())
        try:
            while not done.is_set():
                for key, _ in poll.select(0.2):
                    data = key.fileobj.recv(65536)
                    if not data:
                        return
                    # Streams may split a frame or coalesce several. Never interleave partial frames.
                    buf = key.data
                    buf.extend(data)
                    while len(buf) >= 4:
                        length = int.from_bytes(buf[:4], "big") + 4
                        if length > 65540:
                            raise ValueError("oversize Ethernet frame")
                        if len(buf) < length:
                            break
                        for g in guests:
                            if g.incoming != key.fileobj:
                                g.incoming.sendall(buf[:length])
                        del buf[:length]
        except OSError:
            if not done.is_set():
                raise


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--server", type=Path, default=ROOT / "dist/server/tandemd")
    parser.add_argument("--desktop", type=Path, default=ROOT / "core/target/release/tandemd")
    parser.add_argument("--phones", type=int, choices=[0, 1, 2], default=0)
    args = parser.parse_args()
    if {name for _, name in socket.if_nameindex()} != {"lo"}:
        raise SystemExit("Use tools/lab/run in a fresh network namespace.")
    run("ip", "link", "set", "lo", "up")
    if run("ip", "route", "show", "default"):
        raise RuntimeError("Refusing a default route")
    for f in [KERNEL, args.server, args.desktop, Path("/dev/kvm")]:
        if not f.exists():
            raise SystemExit(f"Missing {f}")
    for tool in (
        "busybox",
        "wg",
        "ip",
        "socat",
        "modprobe",
        "cpio",
        "qemu-system-x86_64",
        "tshark",
        "readelf",
        "ldd",
        "node",
        "zstd",
    ):
        if not shutil.which(tool):
            raise SystemExit(f"Missing {tool}. See tools/lab/README.md")
    report = Path(tempfile.mkdtemp(prefix="run-", dir=OUT))
    print("Report", report)
    with tempfile.TemporaryDirectory(dir=OUT, prefix=".private-") as tmp, contextlib.ExitStack() as stack:
        work = Path(tmp)
        images(work, args.server, args.desktop)
        guests = [Guest(n, work, report, stack) for n in NODES]
        done = threading.Event()
        threading.Thread(target=segment, args=(guests, done), daemon=True).start()
        stack.callback(done.set)
        tokens = [g.line("READY ") for g in guests]
        if any(len(t) != 43 for t in tokens):
            raise RuntimeError("Malformed guest startup message")
        print("Booted three diskless Linux VMs")

        def scenario(action, count=0):
            config = json.dumps({"tokens": tokens, "action": action, "count": count}).encode()
            return json.loads(run("node", HERE / "scenario.mjs", input=config, timeout=90))

        tests = []

        def record(results):
            tests.extend(results["tests"])
            print(f"PASS {len(results['tests'])} checks, including {tests[-1]}")

        if not health(18102, report):
            raise RuntimeError("VPN not reachable before test")
        guests[1].command("down", "DOWN")
        if health(18102) or not health(18103):
            raise RuntimeError("VPN isolation failed")
        for _ in range(14):
            if scenario("vpn")["vpn"] == "missing":
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("Desktop did not detect VPN going down")
        guests[1].command("up", "UP")
        for _ in range(14):
            if health(18102) and scenario("vpn")["vpn"] == "listening":
                break
            time.sleep(0.5)
        else:
            raise RuntimeError("VPN did not recover")
        record(
            {"tests": ["two independent VPN paths", "no direct fallback with VPN down", "desktop detects VPN down and restored"]}
        )
        record(scenario("core"))
        tokens[0] = guests[0].command("restart", "READY ")
        record(scenario("reconnect"))
        if args.phones:
            from phones import Phones

            suite = Phones(work, stack)
            phones = []
            for n in range(1, args.phones + 1):
                phone = suite.boot(n)
                if n == 1:
                    tests.append("Android scanner stays in an inset square and closes to the form")
                phone.pair(scenario("guest_code" if n == 2 else "code")["code"], limited=n == 2)
                phones.append(phone)
                print("Paired Android", n, "and joined device network")
            record(scenario("mobile", args.phones))
            if phones[0].shell("stat -c %s /sdcard/Download/Tandem/empty.txt") != "0":
                raise RuntimeError("Expected a zero-byte file in Android Downloads")
            tests.append("Android Downloads contains the zero-byte file after the round trip")
            for i, phone in enumerate(phones, 1):
                phone.find("LabReady")
                tests.append(f"Android {i} displayed the PC message")
            if len(phones) == 2:
                for i, phone in enumerate(phones):
                    text = "HelloFromPhone" + str(i + 1)
                    phone.message(text)
                    phones[1 - i].find(text)
                    tests.append(f"Android {i + 1} to Android {2 - i}")
                    print("PASS", tests[-1])
                phones[0].tap("Leave network")
                phones[0].find("Join network")
                phones[1].find("That device left.")
                tests.append("Android clears a selected recipient when it leaves")
                phones[0].tap("Join network")
                phones[0].find("Connected")
                phones[1].find("Send to")
                tests.append("Android can rejoin without a new pairing")
                phones[1].message("WelcomeBack")
                phones[0].find("WelcomeBack")
                tests.append("Delivery after Android rejoins")
            # Only this disposable AVD grants mirroring. No personal phone is attached.
            first = phones[0]
            first.shell("cmd notification allow_listener dev.tandem.app/.Mirror")
            time.sleep(2)
            first.shell("cmd notification post -t TandemLab tandem-preserve KeepInShade")
            record(scenario("notifications"))
            time.sleep(2)
            if "tandem-preserve" not in first.shell("cmd notification list"):
                raise RuntimeError("Mirrored notification disappeared from Android")
            tests.append("Mirrored notification remained in the Android shade")
    inspect(report, TOOLS)
    tests.append("Wireshark verified all three Ethernet captures")
    artifacts = {"Headless": args.server, "Desktop": args.desktop}
    if args.phones:
        artifacts["Android"] = suite.apk
    (report / "checks.json").write_text(json.dumps(tests, indent=2) + "\n")
    render(report, tests, args.phones, artifacts)


if __name__ == "__main__":
    main()
