#!/usr/bin/env python3
"""Searches what a recorded run sent for marks, in the forms a program might send them.

    python3 marks.py RECORD_DIR MARK...

Each mark is looked for as it is and as UTF-16, base64 (at each of its three offsets), hex, percent
escapes, reversed, and as its MD5, SHA-1 and SHA-256; and again in request bodies put together from
their chunks, and inside every gzip or deflate part. What cannot be read, another encoding or a
WebSocket, is reported. Packets and DNS names are searched too. Prints one line per mark and host.
"""

import base64
import collections
import hashlib
import json
import pathlib
import re
import sys
import urllib.parse
import zlib


def forms(mark):
    raw = mark.encode()
    yield "plain", raw
    yield "utf-16", mark.encode("utf-16-le")
    yield "hex", raw.hex().encode()
    yield "percent", "".join(f"%{byte:02X}" for byte in raw).encode()
    yield "reversed", raw[::-1]
    for offset in range(3):
        # Only the characters that depend on the mark alone: the edges mix with what stands beside it.
        text = base64.b64encode(b"\0" * offset + raw).rstrip(b"=")
        inner = text[(4 if offset else 0) : len(text) - (1 if (len(raw) + offset) % 3 else 0)]
        yield "base64", inner
        yield "base64", inner.replace(b"+", b"-").replace(b"/", b"_")
    for name in ("md5", "sha1", "sha256"):
        digest = hashlib.new(name, raw)
        yield name, digest.hexdigest().encode()
        yield name, digest.digest()


def dechunked(data):
    """The bodies that were sent in chunks, each put together; one that breaks off, as far as it goes."""
    for head in re.finditer(rb"(?i)\r\ntransfer-encoding: *chunked\r\n(?:[^\r\n]+\r\n)*\r\n", data):
        at, body = head.end(), b""
        while size := re.compile(rb"([0-9a-fA-F]+)[^\r\n]*\r\n").match(data, at):
            length = int(size[1], 16)
            if length == 0:
                break
            body += data[size.end() : size.end() + length]
            at = size.end() + length + 2
        yield body


def unpacked(data):
    """Every compressed part that opens."""
    for start in (m.start() for m in re.finditer(rb"\x1f\x8b\x08|\x78[\x01\x5e\x9c\xda]", data)):
        try:
            yield zlib.decompressobj(47).decompress(data[start:], 1 << 26)
        except zlib.error:
            continue


def find(data, mark):
    hits = set()
    plain = [data, *dechunked(data)]
    for where, part in [*(("", part) for part in plain), *(("compressed ", part) for whole in plain for part in unpacked(whole))]:
        low = part.lower()
        hits |= {where + name for name, form in forms(mark) if form in part or form.lower() in low}
    return hits


def main():
    record, marks = pathlib.Path(sys.argv[1]), sys.argv[2:]
    found, hosts = collections.defaultdict(set), collections.Counter()
    for line in (record / "connections.jsonl").read_text().splitlines():
        row = json.loads(line)
        hosts[row["host"]] += 1
        data = (record / "sent" / f"{row['n']:04}.bin").read_bytes()
        other = re.search(rb"(?im)^content-encoding: *(?!gzip|deflate|identity)(\S+)", data)
        if other:
            print(f"UNREADABLE\t{row['host']}\t{other.group(1).decode()}")
        packed = len(re.findall(rb"(?im)^content-encoding: *(?:gzip|deflate)", data))
        if packed > sum(1 for whole in [data, *dechunked(data)] for _ in unpacked(whole)):
            print(f"UNREADABLE\t{row['host']}\ta compressed body that does not open")
        if re.search(rb"(?im)^upgrade: *websocket", data):
            print(f"UNREADABLE\t{row['host']}\twebsocket")
        for mark in marks:
            found[mark, row["host"]] |= find(data, mark)
    other = {"(DNS names)": (record / "dns.tsv").read_bytes()}
    for file in sorted((record / "packets").iterdir()):
        other[f"({file.stem} packets)"] = file.read_bytes()
    for where, data in other.items():
        for mark in marks:
            found[mark, where] |= find(data, mark)
    for mark in marks:
        for host in [*sorted(hosts), *other]:
            hits = found[mark, host]
            print(f"{mark}\t{host}\t{', '.join(sorted(hits)) if hits else '-'}")


if __name__ == "__main__":
    main()
