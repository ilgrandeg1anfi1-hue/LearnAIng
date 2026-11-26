"""Runs SearXNG for LearnAIng (ADR 021).

LearnAIng keeps this process's stdin open: end of input means the app quit or crashed, so the server never outlives it.

The server binds 127.0.0.1 on a port the system picks, then prints it (LEARNAING_PORT=<n>): no other process can take
the port between choosing and binding it. Only LearnAIng's own requests get through: the Host header must be exactly
127.0.0.1:<port> (a DNS-rebinding page sends its own host name) and a browser request from a web page (Origin or
Sec-Fetch-Site other than "none") is refused.
"""

import os
import sys
import threading


def _exit_with_app():
    sys.stdin.buffer.read()
    os._exit(0)


threading.Thread(target=_exit_with_app, daemon=True).start()

# Importing the web app loads the settings and the engines.
from searx import webapp  # noqa: E402
from werkzeug.serving import make_server  # noqa: E402

FORBIDDEN = b"Forbidden"
allowed_host = None


def guarded(environ, start_response):
    if (
        environ.get("HTTP_HOST") != allowed_host
        or environ.get("REMOTE_ADDR") != "127.0.0.1"
        or "HTTP_ORIGIN" in environ
        or environ.get("HTTP_SEC_FETCH_SITE", "none") != "none"
    ):
        start_response("403 Forbidden", [("Content-Type", "text/plain"), ("Content-Length", str(len(FORBIDDEN)))])
        return [FORBIDDEN]
    return webapp.app(environ, start_response)


# What webapp.run() does (Flask's development server, threaded), on a port chosen by the system.
server = make_server("127.0.0.1", 0, guarded, threaded=True)
allowed_host = f"127.0.0.1:{server.server_port}"
print(f"LEARNAING_PORT={server.server_port}", flush=True)
server.serve_forever()
