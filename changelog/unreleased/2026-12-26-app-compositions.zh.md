# Agent 编写应用时可以直接用的页面片段

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `agent-development`, `kit-site`

[English](2026-12-26-app-compositions.md)

Agent 为你编写应用时，除了整页模板和单个组件，现在还有十个页面片段可以用：带搜索、筛选和批量操作的列表，数字加图表，单个事物的页头，可保存和撤销的设置，新建或编辑的对话框，分步表单，左侧列表加右侧内容，带进度的文件上传，向 Agent 提问，以及首次使用的准备清单。Agent 复制其中一个，再按你的任务修改。每个片段都有中英文，适配浅色和深色、手机和键盘操作，也处理了加载中、没有内容和加载失败。

## 细节

- 片段在 `skills/penguin-plugin/compositions/`；`ask-agent-handler.ts` 是 `ask-agent.tsx` 的服务端部分。
- Skill 的索引把片段写在组件之前；名称和文件对不上时，生成脚本会停下。
- 测试按服务端的方式编译每个片段，用 UI 规则检查，并画出它的所有状态。
- Skill 直接给出复制片段的命令；每个片段都写明，边距来自外面的 `PageFrame`。
- `look.mjs --design` 新增规则 `against-the-edge`：文字离页面侧边不到 12 px、控件不到 8 px 时会指出来。
