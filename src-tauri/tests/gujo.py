"""macOS: python3 -I tests/gujo.py [path to a trusted, stamped Gujo .app]."""
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
import subprocess
import sys
import threading

root = Path(__file__).resolve().parents[1]
binary = root / 'target' / 'gujo-tests'
binary.parent.mkdir(exist_ok=True)
subprocess.run(['xcrun', 'clang', '-fobjc-arc', '-Werror', '-mmacosx-version-min=12.0',
                '-framework', 'AppKit', '-framework', 'Security', '-framework', 'LocalAuthentication',
                str(root / 'tests/gujo.m'), '-o', str(binary)], check=True)


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        expected = 'Bearer synthetic' if self.server is origin else None
        if self.headers.get('Authorization') != expected:
            self.send_error(403)
            return
        if self.server is origin:
            self.send_response(302)
            self.send_header('Location', f'http://localhost:{storage.server_port}/archive')
        else:
            self.send_response(200)
            self.server.received += 1
        self.end_headers()
        self.wfile.write(b'ok')


with HTTPServer(('127.0.0.1', 0), Handler) as origin, HTTPServer(('127.0.0.1', 0), Handler) as storage:
    storage.received = 0
    for server in (origin, storage):
        threading.Thread(target=server.serve_forever, daemon=True).start()
    try:
        subprocess.run([str(binary), f'http://127.0.0.1:{origin.server_port}/download', *sys.argv[1:]], check=True)
        assert storage.received == 2
    finally:
        origin.shutdown()
        storage.shutdown()
print('Gujo policy and cross-origin redirect tests passed.')
