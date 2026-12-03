# Eval capability requires the cell image; Linux uses the host uid

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-adapter`

[中文版](2026-12-03-rsi-eval-image.zh.md)

The adapter now advertises `eval.run` only when Docker and the configured eval image (default `rsi-codex-cell:0.173.0`) are both present; `--eval-image` / `RSI_EVAL_IMAGE` select another tag. Added the cell Dockerfile, a single `VERSION` file, and a build script. On Linux the container runs as the host uid (non-root) or 65532 (root host), with cell roots 0777 and inputs 0644 so both can read and write them.
