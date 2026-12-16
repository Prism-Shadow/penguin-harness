# Web：查看一轮对话改了哪些文件，点开回复里提到的文件

- **Date:** 2026-12-16
- **Type:** feature
- **Scope:** `library/workspace`, `library/session`, `server`, `web`, `ui`
- **Issue:** [#1499](https://github.com/Prism-Shadow/penguin-harness/issues/1499)

[English](2026-12-16-chat-file-changes.md)

一轮对话改过文件时，回复下方会出现一张卡片，写明改了几个文件，以及每个文件增删了多少行。点击文件，侧栏新增的**改动**面板会显示逐行对比。

## 卡片与面板

- 面板可以看最近一轮、其他任意一轮，或整个会话。每个文件在原处展开对比，可以单栏看，也可以左右对照。
- 同一行改过几次，只显示最终的改动；改完又改回去的不再列出。子 Agent 的编辑也算在内。
- 改动取自 Trace 里 `edit_file` 和 `write_file` 的记录，所以以前的会话也能看，工作区也不需要是 git 仓库。命令改动的文件不会列出。

## 步骤里的对比

- 展开 `edit_file` 或 `write_file` 步骤，看到的是对比，不再是原始参数和输出。
- 等待审批的 `edit_file` 调用会以对比显示它要替换的内容。

## 回复里的文件名

- 行内代码写的是工作区里的文件时，点击会在文件面板中打开；带行号（`src/app.ts:42`）或只写了后半段路径也可以。文件链接同样如此。
- 文件名显示为链接，前面带有对应文件类型的图标，不再和行内代码相似。公司模式里的文件路径、改动卡片里的文件和附件也使用同一套图标。
- 原先列出「回复提到的文件」的卡片已移除，现在直接点文件名即可。

## 细节

- 新增接口：`GET /api/sessions/:sessionId/task-changes` 列出各个 Task 改过的文件和行数；`GET /api/sessions/:sessionId/changes` 返回具体改动，加 `?task=<id>` 只看其中一个 Task。
