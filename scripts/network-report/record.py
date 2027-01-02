#!/usr/bin/env python3
"""Run a program where every connection it opens is recorded in clear, and nothing else gets out.

    python3 record.py --work DIR [--local HOST=PORT] [--mount NAME=PATH] [--offline] -- COMMAND...

The command runs in network, mount and process namespaces of its own (Linux, no root). That network
has one interface, loopback, and a route that makes every address on the internet local, so each
packet the process tree sends ends here:

- a DNS server answers every name with an address of its own, and writes the name down;
- a listener on ports 80 and 443 takes each connection, ends its TLS with a certificate authority
  made for this run (the command is told to trust it), writes down what was sent, and passes it on
  to the real host through a relay outside;
- a packet reader writes down every packet to an address outside this machine, whatever its
  protocol or port, and keeps what was in it unless the listener has it already. Ports other than
  80, 443 and DNS lead nowhere: the attempt is recorded and fails.

What it writes to DIR/record:

    dns.tsv            time, name, query type
    connections.jsonl  one line per connection: time, host, port, TLS, the process, bytes each way
    sent/NNNN.bin      the bytes the command sent on that connection, decrypted
    packets.tsv        protocol, destination, port, packets, bytes, first seen
    packets/           what was in the packets, one file per row that is not TCP 80 or 443
    ca.pem             the authority of this run

The command sees DIR as /mnt and has an empty home there (/mnt/home) and an empty /tmp. The real home
folder is hidden from it. --mount NAME=PATH shows it one more folder, read-only, as /mnt/NAME.
--local HOST=PORT sends HOST to a server of the command's own on 127.0.0.1:PORT, recorded like any
other host: that is how a stand-in model service is watched on the same path as the rest.

Only the Python standard library, `unshare`, `ip`, `mount` and `openssl` are used.
"""

import argparse
import json
import os
import pathlib
import secrets
import shlex
import signal
import socket
import ssl
import struct
import subprocess
import sys
import threading
import time

CONNECT_TIMEOUT = 15
IDLE_TIMEOUT = 300
KINDS = {6: "tcp", 17: "udp", 1: "icmp", 58: "icmp6"}


def log(line):
    print(f"[record] {line}", file=sys.stderr, flush=True)


# ---------------------------------------------------------------- outside: the relay


def relay_server(path, token, offline):
    """Connects to real hosts for the recorder. It is the only way out of the namespace.

    The command has the recorder's user, so it can open the socket. It cannot know the token, which
    is in the environment of a process that its own /proc does not show.
    """
    server = socket.socket(socket.AF_UNIX)
    server.bind(path)
    server.listen(256)

    def serve(client):
        try:
            head = b""
            while not head.endswith(b"\n"):
                byte = client.recv(1)
                if not byte:
                    return
                head += byte
            given, host, port = head.decode().split()
            if not secrets.compare_digest(given, token):
                log("something without the token asked the relay for a way out: refused")
                raise OSError("refused")
            if offline:
                raise OSError("offline run")
            upstream = socket.create_connection((host, int(port)), CONNECT_TIMEOUT)
        except (OSError, ValueError) as err:
            client.sendall(f"no {type(err).__name__}: {err}\n".encode())
            client.close()
            return
        client.sendall(b"ok\n")
        pump(client, upstream)

    while True:
        client, _ = server.accept()
        threading.Thread(target=serve, args=(client,), daemon=True).start()


def pump(a, b, on_a=None, on_b=None):
    """Copies bytes both ways until both sides have closed; the callbacks see what each side sent."""

    def copy(src, dst, seen):
        try:
            while True:
                data = src.recv(65536)
                if not data:
                    break
                if seen:
                    seen(data)
                dst.sendall(data)
        except (OSError, ValueError):
            pass
        for sock, how in ((dst, socket.SHUT_WR), (src, socket.SHUT_RD)):
            try:
                sock.shutdown(how)
            except OSError:
                pass

    back = threading.Thread(target=copy, args=(b, a, on_b), daemon=True)
    back.start()
    copy(a, b, on_a)
    back.join(IDLE_TIMEOUT)
    a.close()
    b.close()


# ---------------------------------------------------------------- inside: names


class Names:
    """A DNS server that gives each name an address of its own (198.18.0.0/15, set aside for tests)."""

    def __init__(self, out):
        self.file = open(out / "dns.tsv", "a", buffering=1)
        self.by_name, self.by_address = {}, {}
        self.lock = threading.Lock()

    def address(self, name):
        with self.lock:
            if name not in self.by_name:
                n = len(self.by_name) + 1
                address = f"198.18.{n // 250}.{n % 250 + 1}"
                self.by_name[name], self.by_address[address] = address, name
            return self.by_name[name]

    def answer(self, query):
        pos, labels = 12, []
        while query[pos]:
            labels.append(query[pos + 1 : pos + 1 + query[pos]].decode("latin1"))
            pos += query[pos] + 1
        kind = struct.unpack(">H", query[pos + 1 : pos + 3])[0]
        name = ".".join(labels).lower()
        label = {1: "A", 28: "AAAA"}.get(kind, str(kind))
        self.file.write(f"{time.time():.3f}\t{name}\t{label}\n")
        question, count, record = query[12 : pos + 5], 0, b""
        if kind == 1:
            count = 1
            record = b"\xc0\x0c\x00\x01\x00\x01\x00\x00\x00\x3c\x00\x04" + socket.inet_aton(self.address(name))
        return query[:2] + b"\x81\x80" + struct.pack(">HHHH", 1, count, 0, 0) + question + record

    def serve(self):
        server = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        server.bind(("0.0.0.0", 53))
        while True:
            query, client = server.recvfrom(4096)
            try:
                server.sendto(self.answer(query), client)
            except (IndexError, struct.error, OSError):
                pass


# ---------------------------------------------------------------- inside: packets


class Packets:
    """Every packet to an address that is not loopback, by protocol, destination and port."""

    def __init__(self, out):
        self.out, self.flows, self.lock = out / "packets.tsv", {}, threading.Lock()
        self.kept = out / "packets"
        self.kept.mkdir()
        self.sock = socket.socket(socket.AF_PACKET, socket.SOCK_DGRAM, socket.htons(3))
        self.sock.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 1 << 24)
        self.sock.bind(("lo", 0))

    def serve(self):
        while True:
            data, meta = self.sock.recvfrom(65535)
            if meta[2] != socket.PACKET_OUTGOING:
                continue
            if data[0] >> 4 == 4:
                source, target = socket.inet_ntoa(data[12:16]), socket.inet_ntoa(data[16:20])
                proto, rest = data[9], data[(data[0] & 15) * 4 :]
            else:
                source = socket.inet_ntop(socket.AF_INET6, data[8:24])
                target = socket.inet_ntop(socket.AF_INET6, data[24:40])
                proto, rest = data[6], data[40:]
            if target.startswith("127.") or target == "::1":
                continue
            port = struct.unpack(">H", rest[2:4])[0] if proto in (6, 17) and len(rest) > 3 else 0
            back = struct.unpack(">H", rest[:2])[0] if proto in (6, 17) and len(rest) > 3 else 0
            with self.lock:
                # An answer on a flow already known: from the recorder, or a refusal by the kernel.
                if source == target and (KINDS.get(proto), target, back) in self.flows:
                    continue
            key = (KINDS.get(proto, str(proto)), target, port)
            with self.lock:
                flow = self.flows.setdefault(key, [0, 0, time.time()])
                flow[0] += 1
                flow[1] += len(data)
            if key[0] != "tcp" or port not in (80, 443):
                with open(self.kept / f"{key[0]} {target} {port}.bin", "ab") as file:
                    file.write(rest[8:] if proto == 17 else rest)

    def write(self, names):
        with self.lock:
            rows = sorted(self.flows.items(), key=lambda row: row[1][2])
        with open(self.out, "w") as file:
            for (proto, target, port), (count, size, first) in rows:
                name = names.by_address.get(target, "")
                file.write(f"{proto}\t{target}\t{port}\t{count}\t{size}\t{first:.3f}\t{name}\n")


# ---------------------------------------------------------------- inside: connections


class Authority:
    """A certificate authority for this run, and a certificate per host name."""

    def __init__(self, folder):
        self.folder, self.contexts, self.lock = folder, {}, threading.Lock()
        folder.mkdir()
        self.run(
            "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "7", "-subj", "/CN=network report recorder",
            "-addext", "basicConstraints=critical,CA:TRUE", "-addext", "keyUsage=critical,keyCertSign",
            "-keyout", "ca.key", "-out", "ca.pem",
        )  # fmt: skip
        self.run("req", "-newkey", "rsa:2048", "-nodes", "-subj", "/CN=host", "-keyout", "host.key", "-out", "host.csr")

    def run(self, *args):
        subprocess.run(["openssl", *args], cwd=self.folder, check=True, capture_output=True)

    def context(self, name):
        with self.lock:
            if name not in self.contexts:
                n = len(self.contexts)
                kind = "IP" if name.replace(".", "").isdigit() else "DNS"
                (self.folder / f"{n}.ext").write_text(f"subjectAltName={kind}:{name}\nextendedKeyUsage=serverAuth\n")
                self.run(
                    "x509", "-req", "-in", "host.csr", "-CA", "ca.pem", "-CAkey", "ca.key", "-days", "7",
                    "-set_serial", str(1000 + n), "-extfile", f"{n}.ext", "-out", f"{n}.pem",
                )  # fmt: skip
                context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                context.load_cert_chain(self.folder / f"{n}.pem", self.folder / "host.key")
                context.set_alpn_protocols(["http/1.1"])
                self.contexts[name] = context
            return self.contexts[name]


def owner(port):
    """The process that holds the local end of a connection, from /proc."""
    inode = None
    for table in ("/proc/net/tcp", "/proc/net/tcp6"):
        with open(table) as rows:
            for row in list(rows)[1:]:
                part = row.split()
                if int(part[1].rsplit(":", 1)[1], 16) == port and int(part[2].rsplit(":", 1)[1], 16) in (80, 443):
                    inode = part[9]
    for pid in filter(str.isdigit, os.listdir("/proc")):
        try:
            for fd in os.listdir(f"/proc/{pid}/fd"):
                if os.readlink(f"/proc/{pid}/fd/{fd}") == f"socket:[{inode}]":
                    command = pathlib.Path(f"/proc/{pid}/cmdline").read_bytes().split(b"\0")
                    return " ".join(part.decode(errors="replace") for part in command[:3] if part)[:200]
        except OSError:
            continue
    return "?"


class Connections:
    def __init__(self, out, names, authority, relay, local):
        self.out, self.names, self.authority, self.relay, self.local = out, names, authority, relay, local
        self.file = open(out / "connections.jsonl", "a", buffering=1)
        self.count, self.lock, self.open = 0, threading.Lock(), {}
        (out / "sent").mkdir()

    def serve(self, port):
        server = socket.create_server(("", port), family=socket.AF_INET6, dualstack_ipv6=True, backlog=256)
        while True:
            client, peer = server.accept()
            threading.Thread(target=self.take, args=(client, peer, port), daemon=True).start()

    def take(self, client, peer, port):
        with self.lock:
            self.count += 1
            number = self.count
        address = client.getsockname()[0].removeprefix("::ffff:")
        host = self.names.by_address.get(address, address)
        row = {"n": number, "at": round(time.time(), 3), "host": host, "port": port, "process": owner(peer[1])}
        sent = open(self.out / "sent" / f"{number:04}.bin", "wb", buffering=0)
        sizes = [0, 0]
        with self.lock:
            self.open[number] = (row, sizes)

        def on_sent(data):
            sizes[0] += len(data)
            sent.write(data)

        def on_received(data):
            sizes[1] += len(data)

        try:
            client.settimeout(IDLE_TIMEOUT)
            first = client.recv(1, socket.MSG_PEEK)
            row["tls"] = first == b"\x16"
            if row["tls"]:
                client = self.authority.context(host).wrap_socket(client, server_side=True)
            client.settimeout(IDLE_TIMEOUT)
            if host in self.local:
                upstream = socket.create_connection(("127.0.0.1", self.local[host]), CONNECT_TIMEOUT)
            else:
                upstream = self.outside(host, port, row["tls"])
            pump(client, upstream, on_sent, on_received)
        except (OSError, ValueError) as err:
            row["error"] = f"{type(err).__name__}: {err}"
            # What the client sent is the finding, answer or not: take it before hanging up.
            try:
                client.settimeout(2)
                while data := client.recv(65536):
                    on_sent(data)
            except (OSError, ValueError):
                pass
            client.close()
        sent.close()
        self.enter(number)

    def enter(self, number, **more):
        """Writes the row of a connection, once."""
        with self.lock:
            if number in self.open:
                row, sizes = self.open.pop(number)
                row = {**row, "sent": sizes[0], "received": sizes[1], "seconds": round(time.time() - row["at"], 1), **more}
                self.file.write(json.dumps(row) + "\n")

    def finish(self):
        """The rows of the connections that are still open: what they sent is on disk already."""
        for number in list(self.open):
            self.enter(number, error="still open at the end of the run")

    def outside(self, host, port, tls):
        upstream = socket.socket(socket.AF_UNIX)
        upstream.connect(self.relay)
        upstream.sendall(f"{os.environ['RECORD_TOKEN']} {host} {port}\n".encode())
        answer = b""
        while not answer.endswith(b"\n"):
            byte = upstream.recv(1)
            if not byte:
                break
            answer += byte
        if answer != b"ok\n":
            raise OSError(answer.decode().strip().removeprefix("no "))
        if tls:
            context = ssl.create_default_context()
            context.set_alpn_protocols(["http/1.1"])
            upstream = context.wrap_socket(upstream, server_hostname=host)
        return upstream


# ---------------------------------------------------------------- inside: the namespace


def inside(args):
    """Runs as root of a user namespace of its own: that is nobody outside it."""
    work = pathlib.Path(args.work)
    out = work / "record"
    out.mkdir()
    for command in (
        "ip link set lo up",
        "ip route add local 0.0.0.0/0 dev lo",
        "ip -6 route add local ::/0 dev lo",
    ):
        subprocess.run(command.split(), check=True)

    names = Names(out)
    packets = Packets(out)
    authority = Authority(work / "authority")
    connections = Connections(out, names, authority, args.relay, dict(args.local))
    (out / "ca.pem").write_bytes((work / "authority" / "ca.pem").read_bytes())
    for target, rest in ((names.serve, ()), (packets.serve, ()), (connections.serve, (80,)), (connections.serve, (443,))):
        threading.Thread(target=target, args=rest, daemon=True).start()

    etc = work / "etc"
    etc.mkdir()
    (etc / "resolv.conf").write_text("nameserver 127.0.0.1\n")
    (etc / "hosts").write_text("127.0.0.1 localhost\n::1 localhost\n")
    (etc / "nsswitch.conf").write_text("passwd: files\ngroup: files\nhosts: files dns\n")
    bundle = b""
    for known in ("/etc/ssl/certs/ca-certificates.crt", "/etc/pki/tls/certs/ca-bundle.crt"):
        if os.path.exists(known):
            bundle = pathlib.Path(known).read_bytes()
    (etc / "ca-bundle.crt").write_bytes(bundle + (out / "ca.pem").read_bytes())
    for folder in ("home", "tmp"):
        (work / folder).mkdir(exist_ok=True)

    home = os.path.realpath(os.path.expanduser("~"))
    mounts = [["--rbind", str(work), "/mnt"]]
    for name, path in args.mount:
        (work / name).mkdir(exist_ok=True)
        mounts.append(["--bind", path, f"/mnt/{name}"])
        mounts.append(["-o", "remount,bind,ro", f"/mnt/{name}"])
    if os.path.exists("/etc/ssl/certs/ca-certificates.crt"):
        mounts.append(["--bind", "/mnt/etc/ca-bundle.crt", "/etc/ssl/certs/ca-certificates.crt"])
    # Sockets of the machine's own services (a resolver, a container daemon) would be a way round.
    mounts.append(["-t", "tmpfs", "tmpfs", "/run"])
    mounts.append(["-t", "tmpfs", "tmpfs", home])
    mounts.append(["--bind", "/mnt/tmp", "/tmp"])
    steps = [["mount", *mount] for mount in mounts]
    for name in ("resolv.conf", "hosts", "nsswitch.conf"):
        real = os.path.realpath(f"/etc/{name}")
        if real.startswith("/run/"):
            steps += [["mkdir", "-p", os.path.dirname(real)], ["touch", real]]
        steps.append(["mount", "--bind", f"/mnt/etc/{name}", real])
    setup = " && ".join(shlex.join(step) for step in steps)

    env = {
        "PATH": "/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin",
        "HOME": "/mnt/home",
        "TMPDIR": "/tmp",
        "LANG": "C.UTF-8",
        "TERM": "dumb",
        "USER": "tester",
        "NODE_EXTRA_CA_CERTS": "/mnt/record/ca.pem",
        "SSL_CERT_FILE": "/mnt/etc/ca-bundle.crt",
        "CURL_CA_BUNDLE": "/mnt/etc/ca-bundle.crt",
        "GIT_SSL_CAINFO": "/mnt/etc/ca-bundle.crt",
        "REQUESTS_CA_BUNDLE": "/mnt/etc/ca-bundle.crt",
    }
    # The command is an ordinary user again, with no right over this network.
    child = subprocess.Popen(
        ["unshare", "--mount", "--pid", "--fork", "--kill-child", "--mount-proc", "sh", "-c",
         f'{setup} && cd /mnt && exec unshare --user --map-user={args.uid} --map-group={args.gid} -- "$@"',
         "sh", *args.command],
        env=env,
    )  # fmt: skip
    # unshare itself ignores SIGTERM; killed, it takes the command and all it started along.
    signal.signal(signal.SIGTERM, lambda *_: child.kill())
    while child.poll() is None:
        try:
            child.wait(5)
        except subprocess.TimeoutExpired:
            packets.write(names)
    time.sleep(2)
    connections.finish()
    packets.write(names)
    log(f"{connections.count} connections, {len(names.by_name)} names; see {out}")
    return child.returncode


def pair(text):
    name, _, value = text.partition("=")
    return name, value


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--work", required=True, help="an empty or new folder; the command sees it as /mnt")
    parser.add_argument("--local", action="append", default=[], type=lambda t: (pair(t)[0], int(pair(t)[1])))
    parser.add_argument("--mount", action="append", default=[], type=pair)
    parser.add_argument("--offline", action="store_true", help="record, but let nothing out")
    parser.add_argument("--relay", help=argparse.SUPPRESS)
    parser.add_argument("--uid", default=os.getuid(), help=argparse.SUPPRESS)
    parser.add_argument("--gid", default=os.getgid(), help=argparse.SUPPRESS)
    parser.add_argument("command", nargs=argparse.REMAINDER)
    args = parser.parse_args()
    args.command = args.command[1:] if args.command[:1] == ["--"] else args.command
    args.work = os.path.abspath(args.work)
    if args.relay:
        sys.exit(inside(args))

    os.makedirs(args.work, mode=0o700, exist_ok=True)
    for made in ("record", "authority", "etc"):
        if os.path.exists(os.path.join(args.work, made)):
            sys.exit(f"{args.work}/{made} is left from an earlier run: use a new folder")
    relay_folder = f"/var/tmp/record-{os.getpid()}"
    os.mkdir(relay_folder, mode=0o700)
    relay, token = f"{relay_folder}/relay", secrets.token_hex(16)
    pid = os.fork()
    if pid == 0:
        relay_server(relay, token, args.offline)
    while not os.path.exists(relay):
        time.sleep(0.05)
    try:
        child = subprocess.Popen(
            ["unshare", "--user", "--map-root-user", "--net", "--mount", "--",
             sys.executable, os.path.abspath(__file__), "--relay", relay, "--uid", str(args.uid), "--gid", str(args.gid),
             *sys.argv[1:]],
            env={**os.environ, "RECORD_TOKEN": token},
        )  # fmt: skip
        signal.signal(signal.SIGTERM, lambda *_: child.terminate())
        code = child.wait()
    finally:
        os.kill(pid, signal.SIGTERM)
        os.unlink(relay)
        os.rmdir(relay_folder)
    sys.exit(code)


if __name__ == "__main__":
    main()
