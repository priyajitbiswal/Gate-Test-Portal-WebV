"""Starts the GATE Practice Portal in your web browser (no installer needed).

Use "Start GATE Portal.bat", or run:  python run.py
Everything stays on this computer: the server only accepts connections from this PC.
"""
import os
import socket
import sys
import threading
import webbrowser

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
os.chdir(HERE)

PREFERRED_PORT = 47124


def free_port(port):
    for p in (port, 0):
        try:
            with socket.socket() as s:
                s.bind(('127.0.0.1', p))
                return s.getsockname()[1]
        except OSError:
            continue
    raise SystemExit('No free port found.')


def protect(app, port):
    """Only pages from this portal (on this PC) may talk to the server."""
    from flask import abort, request
    hosts = {f'127.0.0.1:{port}', f'localhost:{port}'}
    origins = {f'http://{h}' for h in hosts}

    @app.before_request
    def local_only():
        if request.host not in hosts:                       # DNS rebinding
            abort(403)
        if request.method not in ('GET', 'HEAD', 'OPTIONS'):
            origin = request.headers.get('Origin')          # other websites
            if origin is not None and origin not in origins:
                abort(403)

    @app.after_request
    def headers(resp):
        resp.headers['X-Content-Type-Options'] = 'nosniff'
        resp.headers['X-Frame-Options'] = 'DENY'
        return resp


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding='utf-8', errors='replace')
    import app as portal
    port = free_port(PREFERRED_PORT)
    url = f'http://127.0.0.1:{port}/'
    protect(portal.app, port)
    portal.init_db()
    portal.import_new_solutions()
    print('\n  GATE Practice Portal is running at  ' + url)
    print('  Your browser should open by itself. If not, copy the address above into it.')
    print('  Keep this window open while you practise. Close it to stop the portal.\n')
    threading.Timer(1.5, lambda: webbrowser.open(url)).start()
    portal.app.run(host='127.0.0.1', port=port, debug=False, threaded=True)


if __name__ == '__main__':
    main()
