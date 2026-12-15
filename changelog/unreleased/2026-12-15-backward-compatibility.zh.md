# 向后兼容

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `web`, `cli`, `server`, `library/plugin`
- **PR:** [#2257](https://github.com/Prism-Shadow/penguin-harness/pull/2257)

[English](2026-12-15-backward-compatibility.md)

## 在不支持取消的旧版服务端上取消安装

[安装可以中途取消](2026-12-15-plugin-install-cancel.zh.md)。早于此版本的服务端不会在流里发 `run` 事件，也会忽略请求里的 `run` id。因此在这类服务端执行安装的服务端部分时，Web App 不提供「取消」：安装弹窗只有「在后台继续」，更新弹窗的「取消」保持禁用，批量下载面板中进行中的行没有取消图标。页面自己执行的步骤，例如把插件添加到智能体、准备其应用，仍可取消并撤销。CLI 中，Ctrl-C 会请服务端取消；服务端做不到时，CLI 会说明并退出，安装在服务端继续。

旧版 Web App 连接新版服务端时不带 `run` id，也会跳过 `run` 事件，行为与以前一样：安装不能取消。

磁盘上没有新形态的数据，也不迁移任何数据。回滚日志只在安装进行期间存在于 `<插件前缀>/.install/` 下。

### 需要做什么

无需操作。更新服务端后即可取消。

### 保留期限

保留到 1.0。准备 1.0 的人移除把缺少 `run` 事件视为「不能取消」的分支：`library/plugin/src/web/use-install-run.ts` 中 `cancelView` 针对服务端部分的 `hidden` 情形、`plugin-package-update.tsx` 与 `plugin-batch-install.tsx` 中 `cancellable === null` 的情形，以及 `packages/cli/src/commands/plugin-install-cancel.ts` 中 `install_not_found` 的重试与 `cannotCancel` 提示。
