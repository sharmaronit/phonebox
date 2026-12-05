#!/usr/bin/env python3
"""
PhoneDock dev server: serves android/app/src/main/assets/www/dock/ straight from the sources and forwards its
/agent/api/* requests to the PhoneBox agent running on this computer, so PhoneDock shows live data in a browser,
or on a phone over USB, without building the app.

    python tools/dock-dev-server.py [port]          # http://127.0.0.1:8791/dock/
    adb reverse tcp:8791 tcp:8791                   # then open http://127.0.0.1:8791/dock/ in the phone's browser
    adb reverse --remove tcp:8791                   # when done

Only the requests PhoneDock makes are forwarded (reading state, sessions, quotas, approvals, config, processes and
icons; the weather relay; media buttons; running a shortcut; ending a program; answering a permission prompt), and the server listens on 127.0.0.1 only. While an adb reverse rule is in
place, any app on the phone can reach it, so remove the rule when you are done previewing.
Only the Python standard library is used.
"""
import re
import subprocess
import sys
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
DOCK = ROOT / 'android/app/src/main/assets/www/dock'
FONTS = ROOT / 'android/app/src/main/assets/www/fonts'
AGENT = 'http://127.0.0.1:8765'
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8791
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
         '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.ttf': 'font/ttf'}

# what PhoneDock asks the agent for, and nothing else
ALLOWED = [
    ('GET', re.compile(r'^/api/(state|work|approvals|quotas|art|config|procs|procs/icon|shortcuts/icon|proxy|wallpaper)$')),
    ('POST', re.compile(r'^/api/media/(playpause|next|prev|seek)$')),
    ('POST', re.compile(r'^/api/procs/kill$')),
    ('POST', re.compile(r'^/api/run/[A-Za-z0-9_.:-]{1,80}$')),
    ('POST', re.compile(r'^/api/approvals/[A-Za-z0-9_.:-]{1,80}$')),
]


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def send(self, code, ctype, body, headers=None):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def handle_any(self):
        u = urlparse(self.path)
        path = u.path
        if path in ('/', '/dock'):
            return self.send(302, 'text/plain', b'', {'Location': '/dock/'})
        if self.command == 'GET' and path.startswith('/ghcal/'):
            user = path[7:]
            if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9-]{0,38}', user):
                return self.send(403, 'text/plain', b'bad user')
            # curl, not urllib: Python on Windows often lacks the CA store GitHub's certificate needs
            try:
                out = subprocess.run(['curl', '-sf', '-A', 'Mozilla/5.0 PhoneDock', f'https://github.com/users/{user}/contributions'],
                                     capture_output=True, timeout=15, check=True).stdout
                return self.send(200, 'text/html; charset=utf-8', out)
            except (subprocess.SubprocessError, OSError):
                return self.send(502, 'text/plain', b'github not reachable')
        if path.startswith('/agent/api/'):
            return self.forward(path[len('/agent'):], u.query)
        if self.command == 'GET' and path.startswith('/dock/'):
            f = (DOCK / (path[6:] or 'index.html')).resolve()
            if DOCK in f.parents and f.is_file():
                return self.send(200, TYPES.get(f.suffix, 'application/octet-stream'), f.read_bytes())
        if self.command == 'GET' and path.startswith('/fonts/'):
            f = (FONTS / path[7:]).resolve()
            if FONTS in f.parents and f.is_file():
                return self.send(200, TYPES.get(f.suffix, 'application/octet-stream'), f.read_bytes())
        self.send(404, 'text/plain', b'not found')

    def forward(self, path, query):
        if not any(self.command == m and rx.match(path) for m, rx in ALLOWED):
            return self.send(403, 'text/plain', b'not a PhoneDock request')
        length = int(self.headers.get('Content-Length') or 0)
        body = self.rfile.read(length) if length else None
        req = urllib.request.Request(AGENT + path + ('?' + query if query else ''), data=body, method=self.command)
        try:
            with urllib.request.urlopen(req, timeout=8) as r:
                return self.send(r.status, r.headers.get('Content-Type', 'application/octet-stream'), r.read())
        except urllib.error.HTTPError as e:
            return self.send(e.code, e.headers.get('Content-Type', 'text/plain'), e.read())
        except (urllib.error.URLError, OSError):
            return self.send(502, 'text/plain', b'PhoneBox agent not reachable on 127.0.0.1:8765')

    do_GET = do_POST = handle_any


if __name__ == '__main__':
    ThreadingHTTPServer.daemon_threads = True
    srv = ThreadingHTTPServer(('127.0.0.1', PORT), Handler)
    print(f'PhoneDock dev: http://127.0.0.1:{PORT}/dock/  (data from the agent at {AGENT})')
    srv.serve_forever()
