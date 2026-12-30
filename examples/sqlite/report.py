"""Reports the SQLite statements of a Python server to `hemostat record --sqlite-listen :5480`:

    from report import report
    db = report(sqlite3.connect("app.db"))

Does nothing unless HEMOSTAT_SQLITE is set to that port. The values bound to a statement leave the
process inside its text, over the loopback interface only; Hemostat stores the text without them.
"""
import json
import os
import socket

_socket = None


def _send(sql):
    global _socket
    try:
        if _socket is None:
            _socket = socket.create_connection(("127.0.0.1", int(os.environ["HEMOSTAT_SQLITE"])), timeout=1)
        _socket.sendall(json.dumps({"sql": sql}).encode() + b"\n")
    except OSError:
        # A recorder that is gone must not trouble the application.
        _socket = None


def report(db):
    if os.environ.get("HEMOSTAT_SQLITE"):
        db.set_trace_callback(_send)
    return db
