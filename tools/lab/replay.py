"""Show one synthetic Tandem health check to an optional local HTTP proxy."""

import argparse
import http.client
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

BODY = b'{"ok":true,"protocol":1}'
ROUTE = "/v1/health"
LOCAL = "127.0.0.1"


class Health(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        if self.path != ROUTE:
            self.send_error(404)
            return
        self.send_response_only(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(BODY)))
        self.send_header("Connection", "close")
        self.end_headers()
        self.wfile.write(BODY)
        self.server.seen.set()

    def log_message(self, *_):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(5)


def replay(proxy_port=None):
    with HTTPServer((LOCAL, 0), Health) as server:
        server.seen = threading.Event()
        thread = threading.Thread(target=server.serve_forever, daemon=True)
        thread.start()
        port = server.server_port
        target = f"http://{LOCAL}:{port}{ROUTE}" if proxy_port else ROUTE
        client = http.client.HTTPConnection(LOCAL, proxy_port or port, timeout=20)
        try:
            client.putrequest("GET", target, skip_accept_encoding=True)
            client.putheader("Connection", "close")
            client.endheaders()
            response = client.getresponse()
            if response.status != 200 or response.read(128) != BODY or not server.seen.wait(1):
                raise RuntimeError("The local fixture did not complete a health check.")
        finally:
            client.close()
            server.shutdown()
            thread.join()
        print(f"PASS GET {ROUTE} on the loopback fixture at {LOCAL}:{port}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--proxy-port", type=int, help="Listener on 127.0.0.1, e.g. Burp Proxy on 8080")
    args = parser.parse_args()
    if args.proxy_port is not None and not 1 <= args.proxy_port <= 65535:
        parser.error("Invalid local proxy port")
    replay(args.proxy_port)
