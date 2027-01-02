#!/usr/bin/env python3
"""Simple local HTTP server for Toy Soldier CTF."""
import http.server
import json
import os
import socketserver
import sys
import tempfile
import webbrowser

PORT = int(os.environ.get("PORT", "8080"))
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
LOGS = {"/local-log/crash": "crash.log", "/local-log/session": "last-session.log"}


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {
        **http.server.SimpleHTTPRequestHandler.extensions_map,
        ".js": "application/javascript",
        ".mjs": "application/javascript",
        ".css": "text/css",
        ".json": "application/json",
        ".glb": "model/gltf-binary",
        ".gltf": "model/gltf+json",
        ".ogg": "audio/ogg",
        ".mp3": "audio/mpeg",
        ".wav": "audio/wav",
    }

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def send_head(self):
        path = self.translate_path(self.path)
        if path.lower().rstrip(" .").endswith(".log"):
            self.send_error(404)
            return None
        return super().send_head()

    def do_POST(self):
        # Write two bounded files only, from the game served by this launcher.
        name = LOGS.get(self.path)
        origin = f"http://127.0.0.1:{self.server.server_address[1]}"
        if (not name or self.headers.get("Origin") != origin
                or self.headers.get_content_type() != "application/json"):
            self.send_error(403)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if not 0 < size <= 16384:
                raise ValueError
            data = json.loads(self.rfile.read(size))
            if not isinstance(data, dict) or not isinstance(data.get("recent"), list):
                raise ValueError
        except ValueError:
            self.send_error(400)
            return
        try:
            with tempfile.NamedTemporaryFile("w", dir=DIRECTORY, delete=False, suffix=".log") as out:
                json.dump(data, out, indent=2)
            os.replace(out.name, os.path.join(DIRECTORY, name))
        except OSError:
            self.send_error(500)
            return
        self.send_response(204)
        self.end_headers()

    def end_headers(self):
        # Ensure JS modules always load cleanly and avoid stale cache during iteration
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def main():
    os.chdir(DIRECTORY)
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    # The page asks for about a hundred modules at once. The default queue of
    # five makes Windows refuse some of them, and the game never starts.
    socketserver.ThreadingTCPServer.request_queue_size = 128
    with socketserver.ThreadingTCPServer(("127.0.0.1", PORT), QuietHandler) as httpd:
        page = "Toy-Soldier-CTF.html" if os.path.isfile("Toy-Soldier-CTF.html") else ""
        url = f"http://127.0.0.1:{PORT}/{page}?localLog=1"
        print(f"Toy Soldier CTF running at {url}")
        print("Press Ctrl+C to stop.")
        if "--no-browser" not in sys.argv:
            webbrowser.open(url)
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\nServer stopped.")


if __name__ == "__main__":
    main()
