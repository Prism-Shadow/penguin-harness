# 下载自动改用镜像

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `server`, `plugins`, `landing`, `ci`, `skills`
- **PR:** [#2607](https://github.com/Prism-Shadow/penguin-harness/pull/2607)

[English](2026-12-30-default-download-mirrors.md)

此前只有原地址的几处下载，现在原地址失败或没有响应时，会自动改用中国大陆可以访问的镜像，不需要任何设置。

## 细节

- **版本检查：** 先查询 GitHub。GitHub 查询失败，或 0.8 秒内没有答复时，再查询发布镜像。镜像的结果不带发布日期。
- **浏览器扩展 zip：** 发布时会把 `penguin-browser-extension.zip` 一并复制到发布镜像。浏览器无法访问 GitHub 且镜像上有该文件时，配对步骤里的链接改为指向镜像。更早的版本在镜像上没有该文件，链接仍指向 GitHub。
- **WSL 沙盒：** 基础 Linux 镜像与校验和先从发行版官方站点获取，再从清华 TUNA 镜像获取，下载的文件始终按校验和核对。**软件包镜像**留空时，软件包先从官方源安装，失败后改用 TUNA。在这里填写的地址仍是唯一使用的地址；建议的 Ubuntu 地址改为 `http://`，因为全新的基础镜像还无法验证 `https://` 地址。
- **首页：** 离线 CLI 安装包与下载页采用同一套规则，在 GitHub 和镜像之间选择。
- **Skill：** `llamafactory`、`vllm` 和 `ollama` 各写明了 PyPI、Hugging Face 或 ollama.com 无法访问时的替代来源。
