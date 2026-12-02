# 内置打包 ripgrep（`rg`）PATH 兜底与「放行只读」命令审批提示

- **Date:** 2026-12-02
- **Type:** feature
- **Scope:** `core`, `cli`, `server`, `web`, `desktop`, `sandbox-wsl`
- **PR:** [#2038](https://github.com/Prism-Shadow/penguin-harness/pull/2038)
- **Issue:** [#2036](https://github.com/Prism-Shadow/penguin-harness/issues/2036)

[English](2026-12-02-bundled-ripgrep-fallback.md)

PenguinHarness 现已内置打包预编译 `rg`（`@vscode/ripgrep`），作为 `exec_command` 与钩子脚本在 `PATH` 末尾的兜底路径；同时在输入框权限选择器与 CLI `--approve` 帮助文案中明确说明「放行只读」审批模式下运行命令仍需批准。

## 细节

- **内置 `rg` 兜底路径**：`@prismshadow/penguin-core`、`@prismshadow/penguin-cli`、桌面应用、各平台独立与通用发布归档，以及热推送 HMR / 远程机器安装镜像归档现均携带 `@vscode/ripgrep`（同时附带包装包的 `LICENSE` 与上游 ripgrep 的 `LICENSE-RIPGREP-MIT`）。命令会话与钩子脚本在登录配置执行完毕后将解析出的 `rg` 目录追加到 `PATH` 末尾（覆盖 `sh`/`bash`/`zsh` 等 Bourne shell、`fish`、`nu` 以及通过环境变量组装的 `pwsh`/`cmd`），本机 `PATH` 已有的 `rg` 始终优先，未预装 `rg` 的干净 Linux、macOS 与 Windows 机器则自动回退至内置二进制。当安装目录位于 Linux `/tmp` 下（如被 bubblewrap 私有 `/tmp` 遮蔽的 AppImage 挂载目录）或包含平台 `PATH` 分隔符时，二进制会按内容哈希转存至用户缓存目录，保证在 `read-only` 与 `workspace-write` 沙盒中同样可执行。内置工具 schema 与系统提示词保持不变。
- **WSL2 沙盒发行版**：`@penguinharness/sandbox-wsl` 在 Ubuntu 与 Alpine 的基础预置软件包列表中加入原生 Linux `ripgrep`，并在诊断检查中校验 `rg` 可用性。
- **权限选择器与 CLI 帮助**：当会话处于 `approvalMode: "read-only"` 时，`PermissionSelect` 通过悬停说明、菜单顶部提示与逐项 `aria-describedby` 无障碍描述说明「放行只读」仅自动放行只读工具而 `exec_command` 仍需手动批准；仅在当前用户与机器确实可选只读沙盒预设或具备管理员开关权限时给出对应操作指引（同时说明工具自动放行及开放网络访问的影响）。CLI `--approve` 的中英文帮助同步补充该说明。
