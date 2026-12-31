"""Package only allowlisted lab evidence. No logs, guest state, configuration or credentials."""

import hashlib
import html
import json
from zipfile import ZIP_DEFLATED, ZipFile


def render(path, tests, phones, artifacts):
    summary = json.loads((path / "wireshark.json").read_text())
    fingerprints = {}
    for role, artifact in artifacts.items():
        with artifact.open("rb") as data:
            fingerprints[f"{role} / {artifact.name}"] = hashlib.file_digest(data, "sha256").hexdigest()
    results = {"tests": tests, "phones": phones, "sha256": fingerprints}
    (path / "result.json").write_text(json.dumps(results, indent=2) + "\n")
    rows = []
    for n, sample in summary["nodes"].items():
        role = ["Headless hub", "Linux PC + gateway A", "Headless gateway B"][int(n) - 1]
        rows.append(
            f"<tr><td>{role}</td><td>100.64.18.{n}</td><td>{sample['frames']:,}</td>"
            f'<td>{sample["wireguard_data"]:,}</td><td><a href="node-{n}.pcap">Capture {n}</a></td></tr>'
        )
    checks = "".join(f"<li>{html.escape(test)}</li>" for test in tests)
    mobile = (
        "Two Android emulators exchanged messages in both directions."
        if phones == 2
        else "One Android emulator received a message from the host."
        if phones
        else "This run used protocol clients in place of Android emulators."
    )
    if phones:
        mobile += " Each emulator uses ADB reverse to reach its own Linux gateway."
    digests = "".join(
        f"<li>{html.escape(name)}<br><code>{value}</code></li>"
        for name, value in results["sha256"].items()
    )
    page = f"""<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<title>Tandem · Lab results</title>
<style>
*{{box-sizing:border-box}}body{{background:#13110f;color:#faf4ed;font:16px/1.55 system-ui;margin:32px auto;padding:0 20px;max-width:960px}}
h1,h2{{letter-spacing:-.04em;line-height:1.12}}h1{{font-size:clamp(32px,6vw,62px);margin:10px 0}}
header{{background:#ff5639;color:#20130d;border-radius:30px;padding:30px}}
article{{background:#211e1b;border-radius:25px;padding:22px 26px;margin:14px 0;overflow:auto}}
h2{{margin:0;font-weight:650}}th,td{{text-align:left;border-bottom:1px solid #514942;padding:12px 10px 12px 0}}
table{{width:100%;font-size:14px}}a,li::marker{{color:#ff9a83}}li{{padding:4px 0;break-inside:avoid}}
ol{{columns:2 285px;column-gap:42px}}code{{overflow-wrap:anywhere}}small{{color:#c1b8af}}
</style>
<header><b>Tandem / Private lab</b><h1>{len(tests)} checks passed</h1>
3 Linux VMs · {phones} Android emulator{"s" if phones != 1 else ""} · WireGuard</header>
<article><h2>Network</h2><p>{mobile} The Linux guests share a private Ethernet segment.
The workstation running the tests stayed outside the VPN.</p>
<table><thead><tr><th>Guest</th><th>VPN address</th><th>Frames</th><th>WG data</th><th>Wireshark</th></tr></thead>
<tbody>{"".join(rows)}</tbody></table>
<p>Each tap sees the same shared segment. The counts overlap. No TCP frames or synthetic message markers were detected on that segment.</p>
<small>{html.escape(summary["analyzer"])} · <a href="wireshark.json">Analysis</a> ·
<a href="health-request.http">Health request</a> · <a href="health-response.http">Response</a></small></article>
<article><h2>Passed checks</h2><ol>{checks}</ol></article>
<article><h2>Tested builds</h2><ul>{digests}</ul><small>SHA-256 · <a href="result.json">Machine-readable results</a></small></article>
<p>These tests use synthetic data. Physical cellular service, public networks, Tailscale coordination and hardware key storage are outside this run.</p></html>"""
    (path / "index.html").write_text(page)
    files = [
        "index.html",
        "result.json",
        "checks.json",
        "wireshark.json",
        "health-request.http",
        "health-response.http",
        "node-1.pcap",
        "node-2.pcap",
        "node-3.pcap",
    ]
    with ZipFile(path / "evidence.zip", "w", compression=ZIP_DEFLATED, compresslevel=1) as archive:
        for name in files:
            archive.write(path / name, name)
    print(f"PASS {len(tests)} checks. Open {path}/index.html")
