#!/usr/bin/env python3
"""Prints what a recorded run sent: every host, by step and process, then the marks found.

    python3 summary.py WORK_DIR [--requests]

--requests prints the head of every request too, one line each. Ends with an error when the search
failed or did not find the planted leak (scenario.py) on each of its four ways out.
"""

import bisect
import collections
import json
import pathlib
import re
import subprocess
import sys

# Where marks.py has to find the planted mark, and in which form.
PLANTED = (
    ("leak.example", "plain"),
    ("leak.example", "compressed plain"),
    ("(DNS names)", "plain"),
    ("(udp 203.0.113.9 9999 packets)", "plain"),
)
REQUEST = re.compile(rb"^(GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS) (\S+) HTTP/1\.1\r$", re.M)


def main():
    work = pathlib.Path(sys.argv[1])
    record = work / "record"
    steps = [line.split("\t") for line in (work / "steps.tsv").read_text().splitlines()]
    starts = [float(at) for at, _ in steps]
    rows = [json.loads(line) for line in (record / "connections.jsonl").read_text().splitlines()]
    table = collections.OrderedDict()
    for row in sorted(rows, key=lambda row: row["at"]):
        name = steps[max(0, bisect.bisect_right(starts, row["at"]) - 1)][1]
        sent = (record / "sent" / f"{row['n']:04}.bin").read_bytes()
        line = table.setdefault((name, row["host"]), [0, 0, 0, set(), set(), []])
        line[0] += 1
        line[1] += row["sent"]
        line[2] += row["received"]
        line[3].add(row["process"].split(" ")[0].rsplit("/", 1)[-1])
        line[4].add(row.get("error", ""))
        line[5] += [f"{m[1].decode()} {m[2].decode()[:160]}" for m in REQUEST.finditer(sent)]
    print("step\thost\tconnections\tsent\treceived\tprocess\terrors")
    for (name, host), (count, sent, received, process, errors, requests) in table.items():
        print(f"{name}\t{host}\t{count}\t{sent}\t{received}\t{', '.join(sorted(process))}\t{'; '.join(filter(None, errors))}")
        if "--requests" in sys.argv:
            for request, times in collections.Counter(requests).items():
                print(f"\t\t{times} x {request}")
    print("\nPackets to anything but ports 80, 443 and the name server:")
    for line in (record / "packets.tsv").read_text().splitlines():
        proto, target, port, *rest = line.split("\t")
        if (proto, port) not in (("tcp", "80"), ("tcp", "443")):
            print(f"  {proto} {target}:{port} {rest[0]} packets {rest[3]}")
    print("\nNames asked for:")
    print("  " + ", ".join(sorted({line.split("\t")[1] for line in (record / "dns.tsv").read_text().splitlines()})))
    print("\nMarks found:", flush=True)
    marks = (work / "marks.txt").read_text().split()
    done = subprocess.run([sys.executable, pathlib.Path(__file__).parent / "marks.py", record, *marks], capture_output=True, text=True)
    lines = [line for line in done.stdout.splitlines() if not line.endswith("\t-")]
    print("\n".join("  " + line.replace("\t", "  ") for line in lines), done.stderr)
    hosts = len({row["host"] for row in rows})
    print(f"\n{len(marks)} marks, searched in what was sent to {hosts} hosts.")
    hits = {(mark, where): forms.split(", ") for mark, where, forms in (line.split("\t") for line in lines if line.count("\t") == 2)}
    missed = [f"{form} at {where}" for where, form in PLANTED if form not in hits.get((marks[0], where), [])]
    if done.returncode or missed:
        sys.exit(f"THIS RUN PROVES NOTHING: {'the search failed' if done.returncode else 'planted leak not found: ' + ', '.join(missed)}")
    print("The planted leak was found on all four ways out.")


if __name__ == "__main__":
    main()
