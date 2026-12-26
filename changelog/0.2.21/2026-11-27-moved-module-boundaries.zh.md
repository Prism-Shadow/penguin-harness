# 模块搬迁后，模块边界守卫照旧看住它们

- **Date:** 2026-11-27
- **Type:** fix
- **Scope:** `core`, `server`, `web`
- **PR:** [#1931](https://github.com/Prism-Shadow/penguin-harness/pull/1931)

[English](2026-11-27-moved-module-boundaries.md)

服务端的机器、终端与沙盒域迁入了各自的 library 包，盯着它们的检查也随迁过去，规则继续读它
们一直在读的代码：

- 接口类可以在接口表里钉住自己的键（`@Interface("<module>#<Name>")`），数据类型也可以用同样
  的方式钉键（声明上的 `@pinnedKey "<module>#<Name>"`）。搬移过的接口 —— `MachineSession`、
  `Machines`、`MachineSessionForward`、`RemoteTerminals`、`Sandbox`、`Terminals` —— 以及
  transport 的契约类型都带着服务端已发布表格里写下的键，因此从更早构建热更仍会接管在持的
  SSH 会话，manifest 里点名旧键的插件也照常加载。
- 公开的 `/api` 类型重新导出 `MachineUninstallRequest`。
- Tailwind 扫描搬移后的 web 半部（`library/*/src/web`），gallery 的 typecheck 映射它们编译
  所依赖的 internal hub，机器与工作区标记里写下的宽屏与高度工具类因此回到样式产物。
- transport 边界守卫扫描搬移后的实现与服务端的重导出 shim；web 模块清单重新登记终端的
  web 半部（入口、允许的依赖、双语词条与单测发现都再次受检）；表单、快捷键、菜单、原生
  title 与剪贴板守卫读得到搬移后的文件；覆盖率也把它们计入。
- upgrade、checkout-image、shipped-image 与 pty-module 的旧入口保持原签名，并默认使用本
  服务端自己的 pushed-build 读取器、写入器与解包器。
