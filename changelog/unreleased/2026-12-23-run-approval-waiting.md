# `penguin run` and `penguin session input` say when they leave a Task waiting for an approval

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `server`, `plugins`, `docs`
- **PR:** [#2417](https://github.com/Prism-Shadow/penguin-harness/pull/2417), [#2385](https://github.com/Prism-Shadow/penguin-harness/pull/2385)

[中文版](2026-12-23-run-approval-waiting.zh.md)

`penguin run` and `penguin session input` could leave a Task that waited for an approval and exit 0 without a word, at the end of `--timeout` for example. They now exit 3 in that case, and name the command that shows the question and takes the answer: `penguin chat --resume <session_id>`.

## Details

- Exit 3 is for commands that waited: at the end of `--timeout`, from `penguin session input` without `-m`, and after a message to a Session that was already running, without a terminal. That last case was exit 1. With `--json`, `pendingApprovals` counts the waiting calls, and `error.code` is `approval_waiting`.
- `--background` and `--timeout 0` do not wait, so they exit 0. If a call waits already, they print the same command on stderr, and `--json` has `pendingApprovals`.
- If the Session asks but nothing waits yet, the exit code is 0, the command is printed as well, and `--json` has `mayWaitForApproval: true`.
- `penguin run --approve always-ask` asks on its own input. If nobody answered there, neither `--timeout`, nor the end of the run, nor a server that went away ended the command. All three do now, the last with exit 1. A program that answers over a pipe and keeps the pipe open no longer holds the command either. Under `--json` the question is printed on stderr, so stdout holds only the JSON object.
- The printed command works in any terminal of this machine. It sets `PENGUIN_HOME` when the data root is not the default one, and has `--server` when the server was named. If the token is only in `PENGUIN_API_TOKEN`, as for a server on another machine, the line says that it must be set there too.
- When `penguin run --background` starts nothing because the Project's mode asks, `--json` prints that error on stdout too.
- `penguin session ls` shows a Session that waits as `needs approval`.
- `--help` and the `penguin-orchestration` Skill describe exit 3, so an agent that starts another one passes the question on instead of reading it as a failure.
