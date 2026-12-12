const TEMPLATE = String.raw`
import contextlib, io, json, select, socket, ssl, sys, threading, traceback

CONTROL_PORT = __CONTROL_PORT__
stop = threading.Event()
send_lock = threading.Lock()
threads = []

def reply(conn, payload):
    line = (json.dumps(payload) + "\n").encode()
    with send_lock:
        try:
            conn.sendall(line)
        except OSError:
            stop.set()

def serve_relay(conn, message, announce):
    field = message["fields"]
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
    context.minimum_version = ssl.TLSVersion.TLSv1_2
    context.maximum_version = ssl.TLSVersion.TLSv1_2
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    context.set_ciphers("PSK")
    psk = bytes.fromhex(field["psk"])
    context.set_psk_client_callback(lambda hint: (None, psk))
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        server.bind(("127.0.0.1", 0))
        server.listen(1)
    except OSError as error:
        server.close()
        reply(conn, {"id": message["id"], "ok": False, "error": "bind failed: %s" % error})
        return
    server.settimeout(30)
    announce(server.getsockname()[1])
    try:
        local, _ = server.accept()
    except OSError as error:
        server.close()
        reply(conn, {"id": message["id"], "ok": False, "error": "nobody connected: %s" % error})
        return
    server.close()
    try:
        local.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        raw = socket.create_connection((field["host"], field["port"]), timeout=15)
        raw.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        tls = context.wrap_socket(raw)
        tls.settimeout(None)
    except Exception as error:
        local.close()
        reply(conn, {"id": message["id"], "ok": False, "error": "TLS-PSK handshake failed: %s %s" % (type(error).__name__, error)})
        return
    local.sendall(bytes([1]))
    try:
        while not stop.is_set():
            ready = [tls] if tls.pending() else select.select([local, tls], [], [], 0.5)[0]
            for end in ready:
                data = end.recv(262144)
                if not data:
                    raise EOFError
                (local if end is tls else tls).sendall(data)
    except Exception:
        pass
    finally:
        local.close()
        tls.close()
    reply(conn, {"id": message["id"], "ok": True, "ended": True})

def run_script(conn, message):
    buffer = io.StringIO()
    code = 0
    try:
        with contextlib.redirect_stdout(buffer):
            exec(compile(message["script"], "<run>", "exec"), {"__name__": "__main__"})
    except SystemExit as exit:
        if exit.code is not None and int(exit.code) != 0:
            code = int(exit.code)
    except BaseException:
        print(traceback.format_exc(), file=buffer)
        code = 1
    reply(conn, {"id": message["id"], "ok": True, "exitCode": code, "output": buffer.getvalue()})

def main():
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        server.bind(("127.0.0.1", CONTROL_PORT))
        server.listen(1)
    except OSError as error:
        print("host: bind failed:", error)
        sys.exit(2)
    connection, _ = server.accept()
    server.close()
    reader = connection.makefile("r")
    for line in reader:
        try:
            message = json.loads(line)
        except ValueError:
            continue
        command = message.get("cmd")
        if command == "ping":
            reply(connection, {"id": message.get("id"), "ok": True, "pong": True})
        elif command == "exec":
            thread = threading.Thread(target=run_script, args=(connection, message), daemon=True)
            thread.start()
            threads.append(thread)
        elif command == "relay":
            ports = {}
            opened = threading.Event()
            def announce(port, ports=ports, opened=opened):
                ports["port"] = port
                opened.set()
            thread = threading.Thread(target=serve_relay, args=(connection, message, announce), daemon=True)
            thread.start()
            threads.append(thread)
            if opened.wait(5):
                reply(connection, {"id": message["id"], "ok": True, "port": ports["port"]})
            else:
                reply(connection, {"id": message["id"], "ok": False, "error": "the relay did not start in time"})
        else:
            reply(connection, {"id": message.get("id"), "ok": False, "error": "unknown command %r" % command})
    stop.set()
    connection.close()

main()
`

export function hostSource(controlPort: number): string {
  return TEMPLATE.replace("__CONTROL_PORT__", String(controlPort))
}
