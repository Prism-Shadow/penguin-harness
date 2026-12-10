# 插件安装显示字节进度、按停滞切断，并在下载前请求用户同意

- **Date:** 2026-11-26
- **Type:** fix
- **Scope:** `server`, `web`
- **PR:** [#1952](https://github.com/Prism-Shadow/penguin-harness/pull/1952)

[English](2026-11-26-plugin-install-progress-and-consent.md)

过去在带 npm 的部署中，发行通道资产安装受固定超时窗口限制且无法上报实时字节进度；同时，创建 Agent 或组织周期巡检可能在未经用户明确确认时触发插件下载或更新。

## Details

- **Server — npm 模式下的发行资产下载：** 带 npm 的部署现在由服务端自行下载发布通道资产（走服务端 `fetch`，遵循服务端出站代理与 CA 信任配置，而非 `.npmrc` 中的代理/CA），流式写入 `<prefix>/.staging/` 下的独占临时文件并实时上报字节进度（与无 npm 直装路径已有的字节进度对齐）。下载过程校验 https/loopback 重定向策略，不对 npm 流式下载和本地解压固化大小上限或超时死线（支持超大插件流式落盘与解压），在提升为 `<prefix>/archives/` 下的内容寻址归档前先校验索引钉住的 sha512 并以恒定内存流式读取 tarball 内 `package.json` 校验包身份，并在 npm 安装后校验 lockfile 记录与实际安装的清单。
- **Server — 停滞检测与清理：** 发行资产下载（含 npm 模式与无 npm 直装路径）不再设总时长上限，仅在连续 30 秒无网络字节到达时切断并切换下一个镜像。未完成或被拒绝的暂存文件不会进入 archives；若 npm 阶段失败或后置校验拒绝，仅清理本次新提升且未被依赖引用的归档，并保留原本可用的旧版本安装。Registry 元数据查询保留绝对超时，npm registry 安装窗口放宽至 10 分钟以兜底卡死而非误杀慢链路。
- **Server 与 CLI — 显式同意：** 创建 Agent 不再自动下载插件库 `defaultInstall` 插件，除非显式传入 `defaultPlugins: true`。CLI 改为通过 `--default-plugins` 选择加入，并始终发送显式布尔值（保证指向旧版服务端时省略参数也会传 `false`），同时保留 `--no-default-plugins` 作为兼容旧脚本的废弃别名。组织周期巡检仅报告可用更新，不再自动更新员工插件。
- **Web — 统一右下角下载停靠栏：** 插件市场批量安装与 Sandbox 后端推荐现在共用右下角非阻塞下载停靠栏，展示结构化安装原因、按机器分组、实时字节进度、单行折叠进度条、区分本机已安装与远端已派发状态，并在下载失败时提供重试、配置插件源与请 Agent 协助配置等恢复入口。
