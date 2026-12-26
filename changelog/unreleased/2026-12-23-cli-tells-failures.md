# `penguin session input` and `--json` say when something failed

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `session`, `plugins`, `docs`
- **PR:** [#2417](https://github.com/Prism-Shadow/penguin-harness/pull/2417)

[中文版](2026-12-23-cli-tells-failures.zh.md)

After a run that failed, `penguin session input` without `-m` printed the last answer and exited 0, as if all were well. It now names the reason and exits 1. When `penguin run --json` or `penguin session input --json` fails itself, stdout holds an object that says why; it was empty.

## Details

- `penguin session input` without `-m` still prints the last answer. If the last run failed or was stopped, the reason is on stderr, and the exit code is 1. That includes a run that a crash of PenguinHarness cut off. With `--json`, an idle Session adds `lastRun` (`completed`, `failed` or `aborted`), and the last two add `error`. `status` stays `idle`.
- When the command itself fails, for example because the Session is busy or PenguinHarness is gone, `--json` prints `status: "failed"` and `error: {code, message}`. The exit code stays 1, and stderr stays as it was. An option or a value that is refused before the command starts, such as `--timeout abc`, still prints to stderr only.
- When the server answers and refuses, for example because there is no such Session or the token is wrong, the command ends at once with the server's own words and code. It called this a lost connection, after five tries.
- Once the message is on its way, only a refusal of the message itself is `failed`. After anything else, such as a lost connection (`connection_lost`) or an error on the way to another machine, `status` is `unknown`, since the run may be going on.
- The `penguin-orchestration` Skill tells Agents about both, so an Agent does not take the text beside a failed run for a finished answer, or send a message twice.
