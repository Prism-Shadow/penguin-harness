# `--timeout` ends `penguin run` even while its own question has no answer

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `cli`, `docs`

[中文版](2026-12-23-run-timeout-open-question.zh.md)

`penguin run --approve always-ask` asks on its own input. If nobody answered there, `--timeout` did not end the command, and neither did the end of the run after somebody answered in the Web App. The command now ends at either, and leaves the call undecided.

## Details

- At `--timeout` with the question open, the exit code is 3, and the command says how to answer the call.
- Under `--json` the question is printed on stderr, so stdout holds only the JSON object. It used to come before the object on the same line.
- `penguin session input` in a terminal behaves the same way.
