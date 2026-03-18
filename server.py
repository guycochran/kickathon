#!/usr/bin/env python3
"""
Kickathon Counter Server
Simple HTTP server that serves the frontend and proxies PTZ camera snapshots.
No dependencies required — uses only Python standard library.

Usage: python3 server.py [port]
Default port: 3000
"""

import http.server
import json
import os
import sys
import urllib.request
import urllib.parse
import urllib.error
from functools import partial

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 3000
PUBLIC_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'public')

# In-memory state
state = {
    'count': 0,
    'goal': 10000,
    'startedAt': None,
    'milestones': []
}


class KickathonHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=PUBLIC_DIR, **kwargs)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)

        if parsed.path == '/api/state':
            self._json_response(state)
        elif parsed.path == '/api/camera-snapshot':
            self._proxy_camera_snapshot(parsed)
        else:
            super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        content_length = int(self.headers.get('Content-Length', 0))
        body = self.rfile.read(content_length) if content_length > 0 else b'{}'

        if parsed.path == '/api/kicks':
            try:
                data = json.loads(body)
                count = data.get('count')
                if isinstance(count, (int, float)) and count >= 0:
                    state['count'] = int(count)
                    if state['startedAt'] is None:
                        from datetime import datetime
                        state['startedAt'] = datetime.now().isoformat()
                    self._json_response(state)
                else:
                    self._json_response({'error': 'Invalid count'}, status=400)
            except json.JSONDecodeError:
                self._json_response({'error': 'Invalid JSON'}, status=400)

        elif parsed.path == '/api/reset':
            state['count'] = 0
            state['startedAt'] = None
            state['milestones'] = []
            self._json_response(state)

        else:
            self.send_error(404)

    def _json_response(self, data, status=200):
        body = json.dumps(data).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', len(body))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(body)

    def _proxy_camera_snapshot(self, parsed):
        params = urllib.parse.parse_qs(parsed.query)
        ip = params.get('ip', ['192.168.1.100'])[0]
        url = f'http://{ip}/cgi-bin/snapshot.cgi'

        try:
            req = urllib.request.Request(url)
            with urllib.request.urlopen(req, timeout=3) as resp:
                data = resp.read()
                content_type = resp.headers.get('Content-Type', 'image/jpeg')

            self.send_response(200)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', len(data))
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            self._json_response({'error': f'Camera unreachable: {str(e)}'}, status=502)

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.end_headers()

    def log_message(self, format, *args):
        # Quieter logging — skip static file requests
        if '/api/' in (args[0] if args else ''):
            super().log_message(format, *args)


if __name__ == '__main__':
    server = http.server.HTTPServer(('0.0.0.0', PORT), KickathonHandler)
    print(f'🦶 Kickathon Counter running at http://localhost:{PORT}')
    print(f'   Open your browser to start counting kicks!')
    print(f'   Press Ctrl+C to stop')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print('\nServer stopped.')
        server.server_close()
