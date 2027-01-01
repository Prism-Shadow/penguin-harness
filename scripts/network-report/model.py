#!/usr/bin/env python3
"""A stand-in model service: OpenAI Chat Completions, streamed, on 127.0.0.1:PORT.

It thinks nothing. It walks an agent through one fixed task, so a run needs no key and no money:
read the file the message names, edit it, run a command beside it, answer. Asked for a picture, it
answers with one from that address. A request with no tools
(a title, a connection test) gets a short sentence.
"""

import json
import re
import sys
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

USAGE = {"prompt_tokens": 1000, "completion_tokens": 20, "total_tokens": 1020}


def text_of(content):
    if isinstance(content, str):
        return content
    return "".join(part.get("text", "") for part in content or [])


def step(request):
    """The next tool call, or the closing sentence, by how many results have come back."""
    tools = {tool["function"]["name"] for tool in request.get("tools") or []}
    messages = request.get("messages", [])
    last_user = max((n for n, m in enumerate(messages) if m["role"] == "user"), default=0)
    named = [re.search(r"FILE=(\S+)", text_of(m.get("content"))) for m in messages]
    named = [match.group(1) for match in named if match]
    picture = re.search(r"PICTURE=(\S+)", text_of(messages[last_user].get("content")) if messages else "")
    if picture and tools:
        return None, f"![A picture]({picture.group(1)})"
    if "read_file" not in tools or not named:
        return None, "A short answer."
    path, done = named[-1], sum(m["role"] == "tool" for m in messages[last_user:])
    calls = [
        ("read_file", {"file_path": path}),
        ("edit_file", {"file_path": path, "old_string": "total = 0", "new_string": "total = 1"}),
        ("exec_command", {"cmd": "ls -la && git status --short && git log -1"}),
    ]
    return (calls[done], None) if done < len(calls) else (None, "I read the file, changed one line and looked at the project.")


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        self.reply(200, "application/json", json.dumps({"object": "list", "data": [{"id": "stand-in", "object": "model"}]}))

    def do_POST(self):
        request = json.loads(self.rfile.read(int(self.headers.get("content-length", 0))) or b"{}")
        call, sentence = step(request)
        if call:
            function = {"name": call[0], "arguments": json.dumps(call[1])}
            message = {"role": "assistant", "content": None}
            message["tool_calls"] = [{"index": 0, "id": f"call_{time.time_ns()}", "type": "function", "function": function}]
        else:
            message = {"role": "assistant", "content": sentence}
        finish = "tool_calls" if call else "stop"
        base = {"id": "chatcmpl-0", "created": int(time.time()), "model": request.get("model")}
        if not request.get("stream"):
            choice = {"index": 0, "message": message, "finish_reason": finish}
            self.reply(200, "application/json", json.dumps({**base, "object": "chat.completion", "choices": [choice], "usage": USAGE}))
            return
        base["object"] = "chat.completion.chunk"
        chunks = [
            {**base, "choices": [{"index": 0, "delta": message, "finish_reason": None}]},
            {**base, "choices": [{"index": 0, "delta": {}, "finish_reason": finish}]},
            {**base, "choices": [], "usage": USAGE},
        ]
        body = "".join(f"data: {json.dumps(chunk)}\n\n" for chunk in chunks) + "data: [DONE]\n\n"
        self.reply(200, "text/event-stream", body)

    def reply(self, status, kind, body):
        body = body.encode()
        self.send_response(status)
        self.send_header("content-type", kind)
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
