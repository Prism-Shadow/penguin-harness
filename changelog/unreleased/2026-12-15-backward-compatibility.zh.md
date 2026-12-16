# 向后兼容

- **Date:** 2026-12-15
- **Type:** feature, fix
- **Scope:** `web`, `cli`, `server`, `core`, `library/plugin`, `library/agent`
- **PR:** [#2257](https://github.com/Prism-Shadow/penguin-harness/pull/2257), [#2144](https://github.com/Prism-Shadow/penguin-harness/pull/2144)

[English](2026-12-15-backward-compatibility.md)

## 在不支持取消的旧版服务端上取消安装

[安装可以中途取消](2026-12-15-plugin-install-cancel.zh.md)。早于此版本的服务端不会在流里发 `run` 事件，也会忽略请求里的 `run` id。因此在这类服务端执行安装的服务端部分时，Web App 不提供「取消」：安装弹窗只有「在后台继续」，更新弹窗的「取消」保持禁用，批量下载面板中进行中的行没有取消图标。页面自己执行的步骤，例如把插件添加到智能体、准备其应用，仍可取消并撤销。CLI 中，Ctrl-C 会请服务端取消；服务端做不到时，CLI 会说明并退出，安装在服务端继续。

旧版 Web App 连接新版服务端时不带 `run` id，也会跳过 `run` 事件，行为与以前一样：安装不能取消。

磁盘上没有新形态的数据，也不迁移任何数据。回滚日志只在安装进行期间存在于 `<插件前缀>/.install/` 下。

### 需要做什么

无需操作。更新服务端后即可取消。

### 保留期限

保留到 1.0。准备 1.0 的人移除把缺少 `run` 事件视为「不能取消」的分支：`library/plugin/src/web/use-install-run.ts` 中 `cancelView` 针对服务端部分的 `hidden` 情形、`plugin-package-update.tsx` 与 `plugin-batch-install.tsx` 中 `cancellable === null` 的情形，以及 `packages/cli/src/commands/plugin-install-cancel.ts` 中 `install_not_found` 的重试与 `cannotCancel` 提示。

下一节由产品负责人于 2026-12-15 确定。

## Git 关联工作树单独保存的记忆

Git 关联工作树中的目录现在与主工作树中的同一目录共享记忆（[对话中的记忆面板只列出与本 Session 相关的记忆](2026-12-12-session-memory.zh.md)）。此前的版本为每个关联工作树单独保存 Workspace 记忆，因此仍需支持的旧形态是：`.workspace` 标记指向关联工作树中某个目录的 Workspace 作用域。

打开数据根时，每个这样的作用域都会一次性并入主工作树对应的作用域。每条记忆都会复制过去：主题文件连同其文件夹、单独的文件夹，以及其他文件。主工作树中已有完全相同内容的记忆不重复复制；名称已被占用的记忆复制为 `<名称>-worktree`，主题中指向其文件夹的链接随之改名。主工作树作用域中的任何内容都不会被覆盖。主工作树的 `MEMORY.md` 为每个复制过来的主题添加一行：工作树索引里有这一行就用它，否则按主题的名称与描述生成。旧作用域保留全部文件并标记为已合并；Agent 设置页不再列出它，Agent 的记忆数也不再计入。

### 范围

本版本的服务端或 SDK 打开的数据根中，所有 Project 的所有 Agent，每次启动检查一次。已标记的作用域会被跳过，因此不会重复合并。工作树已不存在或其主工作树已不存在时，记忆保留在原处。

### 需要做什么

无需操作。工作树的记忆现在出现在 Agent 设置页中主工作树对应的 Workspace 下。若有记忆被改名，比较两份内容，保留需要的那一份。

### 保留期限

保留到 1.0。准备 1.0 的人删除 `packages/core/src/state/worktree-memory-merge.ts` 及其测试、它在 `createAgent`（`packages/core/src/agent.ts`）与服务端 `migrateDataRoot`（`packages/server/src/layout/migrate-data-root.ts`）中的调用，以及 `library/agent` 中对已合并作用域的过滤（`MemoryService.listScopes`、`AgentService.memoryCount`）及其测试。旧作用域作为用户数据保留在磁盘上。
