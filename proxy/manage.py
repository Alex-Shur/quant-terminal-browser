"""Local process control. No HTTP administration endpoint or PID-based kill."""
import argparse
import os
from pathlib import Path
import socket
import subprocess
import sys
import time
import uuid

HERE = Path(__file__).resolve().parent
DATA = HERE.parent / "data"


def marker(port):
    return DATA / f"proxy-{port}.run"


def instance(port):
    try:
        return marker(port).read_text(encoding="ascii").strip()
    except FileNotFoundError:
        return ""


def serve(server):
    """Only the process that bound the port can publish its instance ID."""
    port = server.server_port
    token = uuid.uuid4().hex
    stop = DATA / f"proxy-{token}.stop"
    DATA.mkdir(exist_ok=True)
    marker(port).write_text(token, encoding="ascii")
    server.timeout = 0.5
    try:
        while not stop.exists():
            server.handle_request()
    finally:
        server.server_close()
        stop.unlink(missing_ok=True)
        if instance(port) == token:
            marker(port).unlink(missing_ok=True)


def listening(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=1):
            return True
    except OSError:
        return False


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["start", "status", "stop", "restart"])
    parser.add_argument("--port", type=int, default=4175)
    parser.add_argument("--open", action="store_true")
    parser.add_argument("--verify-moex", action="store_true")
    parser.add_argument("--fresh-ohlcv", action="store_true")
    parser.add_argument("--no-ohlcv-cache", action="store_true")
    args = parser.parse_args()
    port = args.port
    if not 1 <= port <= 65535:
        parser.error("Invalid port")
    address = f"http://127.0.0.1:{port}/"
    token = instance(port)
    running = listening(port)
    if running and (len(token) != 32 or not all(c in "0123456789abcdef" for c in token)):
        sys.exit(f"Port {port} is occupied by an unmanaged server.")
    if args.action == "status":
        print(("Listening: " if running else "Stopped: ") + address)
        return 0 if running else 1
    if running and args.action in ("stop", "restart"):
        stop = DATA / f"proxy-{token}.stop"
        stop.touch()
        try:
            for _ in range(100):
                if instance(port) != token:
                    break
                time.sleep(0.1)
            else:
                sys.exit("Proxy did not acknowledge the stop request.")
        finally:
            stop.unlink(missing_ok=True)
        running = False
    if args.action == "stop":
        print("Stopped: " + address)
        return 0
    if running:
        print("Already listening: " + address)
        return 0
    DATA.mkdir(exist_ok=True)
    log = DATA / f"proxy-{port}.log"
    cmd = [sys.executable, "-B", str(HERE / "proxy.py"), "--moex-proxy", "--port", str(port)]
    for flag in ("open", "verify_moex", "fresh_ohlcv", "no_ohlcv_cache"):
        if getattr(args, flag):
            cmd.append("--" + flag.replace("_", "-"))
    options = ({"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP}
               if os.name == "nt" else {"start_new_session": True})
    with log.open("ab") as output:
        child = subprocess.Popen(cmd, cwd=HERE, stdin=subprocess.DEVNULL,
                                 stdout=output, stderr=subprocess.STDOUT, **options)
    for _ in range(100):
        if child.poll() is not None:
            break
        if instance(port) not in ("", token) and listening(port):
            print(f"Started: {address}\nLog: {log}")
            return 0
        time.sleep(0.1)
    sys.exit(f"Could not confirm startup. Check {log}")


if __name__ == "__main__":
    sys.exit(main())
