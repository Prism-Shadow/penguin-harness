# Eval 能力要求 cell 镜像；Linux 使用宿主 uid

- **Date:** 2026-12-03
- **Type:** fix
- **Scope:** `rsi-adapter`

[English](2026-12-03-rsi-eval-image.md)

Adapter 仅在 Docker 与配置的 eval 镜像（默认 `rsi-codex-cell:0.173.0`）都存在时才声明 `eval.run`；`--eval-image` / `RSI_EVAL_IMAGE` 可指定其他 tag。新增 cell 的 Dockerfile、单一 `VERSION` 文件与构建脚本。Linux 上容器以宿主 uid（非 root）或 65532（root 主机）运行，cell 根目录 0777、输入 0644，两种身份都可读写。
