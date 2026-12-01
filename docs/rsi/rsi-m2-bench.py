"""Windows offline benchmark. Pass the native Codex executable as the only argument."""

import ctypes
from ctypes import wintypes
import json
import os
from pathlib import Path
import platform
import subprocess
import sys
import tempfile
import time
import uuid


def supervised(args, root, env):
    # Start suspended so descendants cannot escape the job during startup.
    kernel = ctypes.WinDLL("kernel32", use_last_error=True)
    kernel.CreateJobObjectW.restype = wintypes.HANDLE
    job = kernel.CreateJobObjectW(None, None)
    if not job:
        raise ctypes.WinError(ctypes.get_last_error())
    job = wintypes.HANDLE(job)
    try:
        with (root / "result.log").open("wb") as log, subprocess.Popen(
            args, env=env, stdout=log, stderr=subprocess.STDOUT,
            creationflags=0x4 | subprocess.CREATE_NO_WINDOW
        ) as p:
            try:
                process = wintypes.HANDLE(int(p._handle))
                if not kernel.AssignProcessToJobObject(job, process):
                    raise ctypes.WinError(ctypes.get_last_error())
                if ctypes.windll.ntdll.NtResumeProcess(process) != 0:
                    raise RuntimeError("resume failed")
                if p.wait(timeout=120):
                    raise RuntimeError("benchmark worker failed")
            finally:
                kernel.TerminateJobObject(job, 1)
                if p.poll() is None:
                    p.kill()
                p.wait(timeout=5)
    finally:
        kernel.CloseHandle(job)
        print((root / "result.log").read_text(), end="")


def encode(obj):
    return json.dumps(obj, separators=(",", ":")).encode() + b"\n"


def fixture(home, turns):
    sid = str(uuid.uuid4())
    stamp = "2026-12-01T00:00:00.000Z"
    path = home / "sessions/2026/12/01" / f"rollout-2026-12-01T00-00-00-{sid}.jsonl"
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("wb") as out:
        def emit(kind, payload):
            out.write(encode(dict(timestamp=stamp, type=kind, payload=payload)))

        emit("session_meta", dict(id=sid, timestamp=stamp, cwd=str(home.parent / "work"),
                                  originator="codex_exec", cli_version="0.172.0",
                                  source="exec", model_provider="openai"))
        for i in range(turns):
            if i == turns - 25:
                checkpoint = out.tell()
            tid = str(uuid.UUID(int=i + 1))
            def event(kind, **fields):
                emit("event_msg", dict(type=kind, **fields))
            event("task_started", turn_id=tid, collaboration_mode_kind="default")
            event("user_message", message=f"q{i}", images=[], local_images=[], text_elements=[])
            event("agent_message", message=f"a{i}" + "x" * 256)
            event("task_complete", turn_id=tid, last_agent_message=None)
    return sid, path, checkpoint


def scan(path, offset, expected):
    start = time.perf_counter_ns()
    with path.open("rb") as f:
        f.seek(offset)
        count = 0
        for line in f:
            obj = json.loads(line)
            if obj["type"] == "event_msg":
                count += 1
    assert count == expected
    return round((time.perf_counter_ns() - start) / 1e6, 2)


def worker(exe):
    home = Path(os.environ["CODEX_HOME"])
    cwd = home.parent / "work"
    version = subprocess.check_output([exe, "--version"], cwd=cwd, timeout=10).decode().strip()
    print(version, platform.platform(), sys.version.split()[0], flush=True)
    sizes = [250, 2500, 5000, 10000, 12500]
    fixtures = [fixture(home, n) for n in sizes]
    with subprocess.Popen([exe, "app-server"], cwd=cwd, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.DEVNULL) as server:
        try:
            seq = 0
            def rpc(method, params):
                nonlocal seq
                seq += 1
                server.stdin.write(encode(dict(id=seq, method=method, params=params)))
                server.stdin.flush()
                for line in server.stdout:
                    msg = json.loads(line)
                    if msg.get("id") == seq:
                        if "error" in msg:
                            raise RuntimeError(msg["error"])
                        return msg["result"], len(line)
                raise EOFError(method)

            rpc("initialize", dict(clientInfo=dict(name="rsi_bench", version="1")))
            for turns, (sid, path, offset) in zip(sizes, fixtures):
                times = []
                for _ in range(4):
                    start = time.perf_counter_ns()
                    result, response_bytes = rpc("thread/read", dict(threadId=sid, includeTurns=True))
                    elapsed = round((time.perf_counter_ns() - start) / 1e6, 2)
                    history = result["thread"]["turns"]
                    assert result["thread"]["id"] == sid and len(history) == turns, len(history)
                    for i, turn in enumerate(history):
                        user, agent = turn["items"]
                        assert user["type"] == "userMessage" and user["content"][0]["text"] == f"q{i}"
                        assert agent["type"] == "agentMessage" and agent["text"] == f"a{i}" + "x" * 256
                    del history, result
                    times.append([elapsed, scan(path, 0, turns * 4), scan(path, offset, 100)])
                print(json.dumps(dict(lines=turns*4+1, file_bytes=path.stat().st_size,
                                      tail_bytes=path.stat().st_size-offset, rpc_bytes=response_bytes,
                                      turns=turns, samples_ms=times)), flush=True)
        finally:
            server.stdin.close()
            try:
                server.wait(timeout=4)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait(timeout=4)


if __name__ == "__main__":
    exe = str(Path(sys.argv[1]).resolve(strict=True))
    if len(sys.argv) == 3 and sys.argv[2] == "--worker":
        worker(exe)
    else:
        with tempfile.TemporaryDirectory(prefix="rsi-bench-") as tmp:
            root = Path(tmp)
            env = {k: os.environ[k] for k in ("SystemRoot", "SystemDrive", "ComSpec", "PATH")
                   if k in os.environ}
            for k, rel in dict(HOME="home", USERPROFILE="home", CODEX_HOME="codex",
                               APPDATA="roaming", LOCALAPPDATA="local", TEMP="tmp", TMP="tmp").items():
                directory = root / rel
                directory.mkdir(exist_ok=True)
                env[k] = str(directory)
            (root / "work").mkdir()
            supervised([sys.executable, "-B", str(Path(__file__).resolve()), exe, "--worker"], root, env)
