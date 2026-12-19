# Web：查看一轮对话改了哪些文件，点开回复里提到的文件

- **Date:** 2026-12-16
- **Type:** feature
- **Scope:** `library/workspace`, `library/session`, `library/organization`, `server`, `web`, `ui`
- **PR:** [#2275](https://github.com/Prism-Shadow/penguin-harness/pull/2275)
- **Issue:** [#1499](https://github.com/Prism-Shadow/penguin-harness/issues/1499)

[English](2026-12-16-chat-file-changes.md)

一轮对话改过文件时，回复下方会出现一张卡片，写明改了几个文件，以及每个文件增删了多少行。点击文件，侧栏新增的**改动**面板会显示逐行对比。

## 卡片与面板

- 面板可以看最近一轮、其他任意一轮，或整个会话。每个文件在原处展开对比，可以单栏看，也可以左右对照。
- 中途停下的一轮也有卡片，列出停下前已经改过的文件。
- 同一行改过几次，只显示最终的改动；改完又改回去的不再列出。子 Agent 的编辑也算在内。
- 改动取自 Trace 里 `edit_file` 和 `write_file` 的记录，所以以前的会话也能看，工作区也不需要是 git 仓库。命令改动的文件不会列出。
- 工作区在 git 仓库里时，面板还可以看**未提交的改动**：内容与 `git diff HEAD` 一致，并加上新文件，所以命令改动的文件也在其中。

## 步骤里的对比

- 展开 `edit_file` 或 `write_file` 步骤，看到的是对比，不再是原始参数和输出。
- 等待审批的 `edit_file` 调用会以对比显示它要替换的内容。

## 回复里的文件名

- 行内代码写的是工作区里的文件时，点击会在文件面板中打开；只写了后半段路径也可以。文件链接同样如此。
- 文件名显示为链接，前面带有对应文件类型的图标，不再和行内代码相似。鼠标悬停时显示完整路径。
- 文件名或链接带行号时（`src/app.ts:42`、`src/app.ts:42-50`、`src/app.ts#L42`），点击会打开源码并跳到对应位置，标出这些行。
- 文件面板的文件树和文件夹选择器也按文件类型显示图标，不再全是同一个灰色纸张图标。改动卡片和附件使用同一套图标。
- 公司模式里的文件路径样式和打开方式相同。员工对话里指向自己工作区之外的文件链接，现在会在预览中打开；之前点击没有反应。
- 原先列出「回复提到的文件」的卡片已移除，现在直接点文件名即可。

## 细节

- 新增接口：`GET /api/sessions/:sessionId/task-changes` 列出各个 Task 改过的文件和行数；`GET /api/sessions/:sessionId/changes` 返回具体改动，加 `?task=<id>` 只看其中一个 Task；`GET /api/sessions/:sessionId/uncommitted-changes` 返回 git 中尚未提交的改动，读取时不会写入仓库，也不会运行仓库自身配置的钩子、过滤器或对比程序。
- `GET /api/projects/:projectId/organizations` 为每个组织返回 `appDataDir`，即 `<app_data_dir>` 所指的绝对路径。
