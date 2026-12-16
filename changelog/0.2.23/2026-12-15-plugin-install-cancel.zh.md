# 插件：安装可以中途取消，取消后一切复原

- **Date:** 2026-12-15
- **Type:** feature
- **Scope:** `web`, `ui`, `server`, `cli`, `library/plugin`, `library/setting`
- **PR:** [#2257](https://github.com/Prism-Shadow/penguin-harness/pull/2257)

[English](2026-12-15-plugin-install-cancel.md)

插件安装进行中，现在有一个「取消」按钮。安装弹窗里，它在「在后台继续」之前；更新弹窗里也有；批量下载面板有「全部取消」，每个排队或进行中的行还有一个取消图标（「取消这一项」）。

取消会立刻停下当前步骤：中止下载，结束 npm 安装及其启动的全部进程，Windows 上也一样。随后按从新到旧的顺序撤销这次安装已做的一切：把插件从添加过的每个智能体上移除，保留其应用的数据文件夹；删除随安装新建的空白智能体；把这次放进服务端插件库的包移除。服务端的插件库文件夹恢复到安装之前的样子：没有解压到一半的包，也没有不完整的 `node_modules`。取消更新会保留旧版本。之后弹窗标题为「已取消安装 X」，停下的那一步有标记，日志逐条列出撤销了什么，最后一行是「已取消」。「返回」「完成」关闭弹窗，再次安装一切照常。

一旦服务端开始为插件的模块重新装配、启用随附的模块，或把插件交给另一台机器，安装就不能再停下。此后按钮换成文字「正在完成…」，安装继续做完。

服务端：

- 安装请求可以带一个 `run` id（`POST …/plugins/installed` 与归档导入）。流里会先发一个 `run` 事件 `{ id, cancellable }`，到提交点时再发一次 `cancellable: false`。
- `DELETE /api/projects/:projectId/plugins/installed/runs/:run` 取消安装：可取消时答 202 `{ state: "cancelling" }`，过了提交点答 409 `install_committing`，没有这次安装答 404 `install_not_found`。被取消的安装本身以 409 `install_cancelled` 结束。
- 关闭页面或断开流不会取消安装。
- 安装改动插件库文件夹之前，服务端先给它做一份快照。安装失败时也会回滚到这份快照，不只是取消时。
- 服务端在安装中途停止的，下次启动时回滚插件库文件夹，并在日志中列出回滚了哪些安装。

CLI 中，`penguin plugin install` 第一次 Ctrl-C 即取消，并以同样方式回滚；第二次 Ctrl-C 不再等待，直接退出。命令以状态码 130 退出。

与旧版服务端的配合见[向后兼容](2026-12-15-backward-compatibility.zh.md)。
