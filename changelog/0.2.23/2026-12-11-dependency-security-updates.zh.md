# 依赖：tar 8、hono 4.13.24 及其余未关闭的 Dependabot 安全公告

- **Date:** 2026-12-11
- **Type:** fix
- **Scope:** `deps`, `plugin`, `machine`, `agent`, `server`, `ui`
- **PR:** [#2141](https://github.com/Prism-Shadow/penguin-harness/pull/2141)

[English](2026-12-11-dependency-security-updates.md)

关闭本仓库未关闭的 Dependabot 告警，glob 7 的告警除外（见文末）。

- **tar 8**（`^8.1.6`，原为 7.5.22），涉及 `server`、`library/{plugin,machine,agent}` 与 `plugins/agent-state-git`：修复仅在 8.x 提供的各项公告，包括异步解包遇到层级很深或很长的符号链接目标时无法捕获的内存耗尽崩溃（GHSA-343g-5v7x-x325、GHSA-5qxq-cgm8-6j7r、GHSA-xm6h-2993-3ch9、GHSA-7c32-79xj-j3jp）、符号链接目标逃出解包目录，以及 PAX 解析差异。tar 8 是一套新 API，各调用点随之迁移：
  - 插件 tarball 读取器（`library/plugin/src/tarball.ts`）改用 `entries()` / `entriesSync()` 读取条目，取代已移除的 `Parser` 流。检查项不变：离开包目录的路径、路径冲突、跳过链接与设备文件、文件数与体积上限；流式解包仍在其打开的所有文件关闭后才返回结果。内存中的 gzip 按体积上限推出的界限解压，一个小小的全零 gzip 在占满内存之前即被拒绝。
  - 凡 tar 8 读法不同之处，读取器随之一致：第一个全零块即结束归档，与 GNU tar、bsdtar 相同；其他 tar 程序会读出不同结果的归档（全局 PAX 头中的 size 或 path、PAX 头之后的 GNU 长文件名）一律拒绝。
  - Machine 安装改用 `create()` 加 `WriteEntry` 打包 HMR 状态；推送资源的解包改用 `extractSync()`。
  - 以 tar.gz 导入的 Agent 包中，目标逃出包目录或层级深达数千级的符号链接会被 tar 跳过，导入照常完成，只是不含该链接。
- **hono 4.13.24**（原为 4.13.13），所有声明处一并升级，修复 GHSA-h7mg-cq63-vhpq（RegExpRouter 跳过通配中间件）、GHSA-4m76-xfj5-7975（`mount()`）、GHSA-4h7h-rv7c-7m2v（`validator('form')`）、GHSA-46wx-v44x-9hh2（`csrf()`）与 GHSA-3gg2-335m-rxc6（`css`）；**@hono/node-server 2.1.11**（GHSA-jpvv-r467-5p4w、GHSA-qv5m-9pm6-hqp3、GHSA-rmxm-3fg6-px4f）。
- 声明了以下依赖的包升级到 **react-router 8.5.3**、**ws 8.23.1** 与 **minimatch 11.0.12**（大版本升级；插件 packlist 对 `Minimatch` 的用法无需改动）。
- **KaTeX 0.19.1**（原为 0.16.47），修复 GHSA-238p-pmpm-9mq7。KaTeX 0.18 为部分 CSS 类名加了 `katex-` 前缀；prose.css 没有用到被改名的类。
- 间接依赖在其上游允许的范围内升级：dompurify 3.5.1、undici 8.14.1、cross-spawn 7.1.2、protobufjs 7.6.6、follow-redirects 1.16.3，以及不再依赖 fast-xml-parser 的 @aws-sdk/xml-builder。
- `pnpm-workspace.yaml` 中的 overrides，每条都注明对应公告与移除条件：`katex`（rehype-katex 仍要求 0.16）、`minimatch@9` / `minimatch@10` 与 `tar@7`（electron-builder 在构建期使用的副本）、`@electron/rebuild>node-gyp` 13（node-gyp 12 无法使用 tar 8；我们的打包流程从不运行它），原有的 `@hono/node-server` 下限提高到 2.1.6。`undici@6` 这条 override 已删除：node-gyp 13 不再引入 undici 6。

未修复：glob 7.2.3（GHSA-c6wh-w8c3-cv3g）。只有 @electron/asar 3.4.1 使用它，而 app-builder-lib 直到 26.18.0 的每个版本都精确锁定该版本，且它经 `promisify` 调用 glob，glob 14 无法替代。桌面端构建设置了 `asar: false`，这段代码从不运行。
