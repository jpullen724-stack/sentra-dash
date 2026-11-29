#!/usr/bin/env python3
"""
Minimal OBD-II -> JSON bridge for a Wi-Fi ELM327 adapter.

The iPad cannot talk to a Bluetooth OBD dongle from a web page (iOS Safari has
no Web Bluetooth), and a Wi-Fi dongle is its own access point. So run this on
something that stays connected to the adapter - a Raspberry Pi is ideal - and
point Sentra Dash's "Engine data bridge URL" at:

    http://<pi-address>:8080/obd

Expects: Python 3.8+. No third-party packages.

    python3 obd-bridge.py --host 192.168.0.10 --port 35000

Then check it:  curl http://localhost:8080/obd
"""

import argparse
import json
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

# ELM327 answers "41 <pid> A B ..." for mode 01 requests.
PIDS = {
    "rpm": ("010C", lambda b: ((b[0] << 8) | b[1]) / 4.0),
    "coolantC": ("0105", lambda b: b[0] - 40),
    "fuelPct": ("012F", lambda b: round(b[0] * 100 / 255, 1)),
    "volts": ("0142", lambda b: ((b[0] << 8) | b[1]) / 1000.0),
    "loadPct": ("0104", lambda b: round(b[0] * 100 / 255, 1)),
    "speedKph": ("010D", lambda b: b[0]),
}

lock = threading.Lock()
state = {}
last_ok = 0.0


def elm_command(sock, cmd, timeout=2.0):
    with lock:
        sock.sendall((cmd + "\r").encode())
        sock.settimeout(timeout)
        buf = b""
        deadline = time.time() + timeout
        while time.time() < deadline:
            try:
                chunk = sock.recv(512)
            except socket.timeout:
                break
            if not chunk:
                break
            buf += chunk
            if b">" in buf:  # ELM327 prompt means the answer is complete
                break
    text = buf.decode("ascii", "ignore").replace(">", "").replace("\r", "\n")
    for line in text.split("\n"):
        line = line.strip().replace(" ", "")
        if not line or line.startswith("SEARCHING") or line.startswith("AT"):
            continue
        # multi-frame replies (CAN) start with a length nibble, keep the 41xx line
        if "41" in line and len(line) >= 6:
            return line[line.index("41"):]
    return ""


def parse(reply, pid_hex):
    """Turn '410C1AF8' into [0x1A, 0xF8]."""
    prefix = "41" + pid_hex[2:]
    if not reply.startswith(prefix) or len(reply) <= len(prefix):
        return None
    data = reply[len(prefix):]
    try:
        return [int(data[i:i + 2], 16) for i in range(0, len(data) - 1, 2)]
    except ValueError:
        return None


def poll_loop(host, port):
    global last_ok
    while True:
        sock = None
        try:
            sock = socket.create_connection((host, port), timeout=5)
            elm_command(sock, "ATZ")
            elm_command(sock, "ATE0")
            elm_command(sock, "ATL0")
            elm_command(sock, "ATS0")
            elm_command(sock, "ATH1")
            elm_command(sock, "ATSP0")

            while True:
                sample = {}
                for key, (cmd, convert) in PIDS.items():
                    raw = elm_command(sock, cmd)
                    data = parse(raw, cmd)
                    if data:
                        try:
                            sample[key] = round(convert(data), 1)
                        except (IndexError, ZeroDivisionError):
                            pass
                    time.sleep(0.05)
                if sample:
                    sample["ts"] = int(time.time() * 1000)
                    state.clear()
                    state.update(sample)
                    last_ok = time.time()
                time.sleep(1.0)
        except OSError:
            time.sleep(3.0)  # adapter asleep or out of range, retry
        finally:
            if sock:
                sock.close()


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.split("?")[0] not in ("/obd", "/"):
            self.send_error(404)
            return
        body = dict(state)
        stale = (time.time() - last_ok) > 10 if last_ok else True
        body["stale"] = stale
        payload = json.dumps(body).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def log_message(self, *args):
        pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="192.168.0.10", help="ELM327 Wi-Fi address")
    ap.add_argument("--port", type=int, default=35000, help="ELM327 TCP port")
    ap.add_argument("--serve", type=int, default=8080, help="port for this bridge")
    args = ap.parse_args()

    threading.Thread(target=poll_loop, args=(args.host, args.port), daemon=True).start()
    print(f"OBD bridge on http://0.0.0.0:{args.serve}/obd  (adapter {args.host}:{args.port})")
    ThreadingHTTPServer(("0.0.0.0", args.serve), Handler).serve_forever()


if __name__ == "__main__":
    main()
