#!/usr/bin/env python3
"""Launch the full Barça Command Centre website and its local football-data API."""
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse, parse_qs
from datetime import datetime, timezone
import json
import webbrowser
import threading
import socket

import barca_api

HOST = "127.0.0.1"
PORT = 8765
ROOT = Path(__file__).resolve().parent
PUBLIC = ROOT / "public"

class BarcaHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC), **kwargs)

    def send_json(self, body, status=200):
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Accept, Content-Type")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_OPTIONS(self):
        self.send_json({"ok": True})

    def do_GET(self):
        parsed = urlparse(self.path)
        query = parse_qs(parsed.query)

        # API requests are handled by the same local server as the website.
        if query.get("type") or parsed.path == "/health":
            if query.get("type", [""])[0] == "health" or parsed.path == "/health":
                self.send_json({"ok": True, "message": "Barça Command Centre is running"})
                return
            try:
                self.send_json(barca_api.get_data(query))
            except Exception as exc:
                self.send_json({
                    "ok": False,
                    "error": str(exc),
                    "source": "ESPN public feed"
                }, 502)
            return

        # Everything else is served from the original public website folder.
        if parsed.path == "/":
            self.path = "/index.html"
        super().do_GET()

    def log_message(self, fmt, *args):
        print("[Barça] " + (fmt % args))

def main():
    if not PUBLIC.is_dir() or not (PUBLIC / "index.html").is_file():
        print("I can't find the public website folder.")
        print("Keep this Python file beside the 'public' folder and barca_api.py.")
        input("Press Enter to close...")
        return

    try:
        server = ThreadingHTTPServer((HOST, PORT), BarcaHandler)
    except OSError:
        print(f"Port {PORT} is already in use.")
        print("Close the old Barça API window first, then run this file again.")
        input("Press Enter to close...")
        return

    url = f"http://{HOST}:{PORT}/"
    print("BARÇA COMMAND CENTRE IS RUNNING")
    print(f"Website: {url}")
    print("Keep this window open while using the website.")
    print("Close this window or press Ctrl+C to stop.")
    threading.Timer(1.0, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nClosing Barça Command Centre...")
    finally:
        server.server_close()

if __name__ == "__main__":
    main()
