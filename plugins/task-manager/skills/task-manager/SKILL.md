---
name: task-manager
description: "See what runs right now in the user's Projects — the Sessions of every app and chat, their Token cost, the tools they are executing, and each process's CPU and memory — through the server's own /api/me/tasks. Use it when the user asks what is running, what an app costs, or which process is taking memory."
version: 2026.12.28.1
---

# Task Manager

One read answers the tree **machine → user → app or Session → process**. It is the same tree as **App Center › Task Manager**.

## Before you start

If the user only invoked this skill, ask what they want to know: what is running, what one app costs, or which process uses the most memory.

## Read the tree

```bash
curl -s "$PENGUIN_API_URL/api/me/tasks" -H "Authorization: Bearer $PENGUIN_API_TOKEN" | jq .
```

Without `jq`, pipe to `python3 -m json.tool`. `?idleLimit=50` lists more idle Sessions (5 by default, 500 at most).

```jsonc
{
  "machine": "…", "idleTotal": 12,                          // idle Sessions in all, listed or not
  "systemUsage": { "collecting": true, "canChange": false }, // whether CPU and memory are sampled
  "tokens": { "cacheRead": …, "cacheWrite": …, "output": …, "total": …, "requests": …, "cost": 0.42 },
  "users": [{
    "userId": "…", "tokens": { … },
    "apps": [{                                               // only apps that opened a Session
      "projectId": "…", "agentName": "…", "workbenchId": "tickets", "workbenchName": "Tickets",
      "tokens": { … }, "sessions": [ … ]
    }],
    "sessions": [{                                           // Sessions no app opened: chats, CLI runs
      "sessionId": "session-…", "title": "…", "agentName": "…", "source": "user",
      "status": "running",                                   // running, compacting or idle
      "tokens": { … }, "cpu": 12.5, "memory": 183500800,
      "processes": [{
        "kind": "background",                                // a command left running; "tool" is a tool call
        "name": "npm run dev", "status": "running",          // running, pending (waits for approval), exited
        "pid": 4821, "cpu": 12.5, "memory": 183500800, "serviceUrl": "http://localhost:5173"
      }]
    }]
  }]
}
```

## Reading it

- Every running Session is listed. Idle ones are cut to the most recent: compare with `idleTotal` before saying "that is all".
- `tokens` cover the last year. A level adds up the Sessions listed under it, so with idle ones cut it is not the app's whole cost: raise `idleLimit` for that, or use `penguin cost`.
- `cost` is in USD, `null` for a Session without a priced request and for every level that holds one: then add up the priced Sessions yourself and say what is missing.
- `cpu` is a share of ONE core (`100` is one core busy), `memory` is bytes resident, both of this moment. `null` means not measured: the process is gone, or `systemUsage.collecting` is `false`. Then say that an administrator can turn it on in **Settings › Plugins › Task Manager**, rather than calling the processes idle.

## Answering

Lead with the answer: for "what is running", one line per app or Session with its state; for "what costs most", by `tokens.cost` or `tokens.total`; for "what takes memory", the processes by `memory`.

This Skill reads. Do not stop or kill anything through the API: the user right-clicks the row in **App Center › Task Manager**, where a Session can be ended and archived and a process stopped.
