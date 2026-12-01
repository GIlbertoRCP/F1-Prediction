"""Zero-config local dev server for site/ with no-cache headers and automatic port fallback.

Usage (from repo root OR inside site/):
    python3 scripts/serve.py          # tries 8000, falls back to 8001..8020 if busy
    python3 scripts/serve.py 8080     # request a specific port
"""
import functools
import http.server
import socket
import sys
from pathlib import Path

SITE_DIR = Path(__file__).resolve().parent.parent / "site"


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        super().end_headers()


def main():
    start_port = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
    handler = functools.partial(NoCacheHandler, directory=str(SITE_DIR))
    server = None
    port = start_port
    for candidate in range(start_port, start_port + 25):
        try:
            http.server.ThreadingHTTPServer.allow_reuse_address = True
            server = http.server.ThreadingHTTPServer(("127.0.0.1", candidate), handler)
            port = candidate
            break
        except OSError:
            continue
    if server is None:
        sys.exit(f"Could not bind any port in {start_port}..{start_port + 24}")
    if port != start_port:
        print(f"Port {start_port} was busy -> serving on http://localhost:{port}")
    else:
        print(f"Serving {SITE_DIR} at http://localhost:{port}  (no-cache enabled, Ctrl+C to stop)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")


if __name__ == "__main__":
    main()
