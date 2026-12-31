# 允许停止钩子向读者说明情况

- **Date:** 2026-12-30
- **Type:** feat
- **Scope:** `library/session`, `library/messaging`, `packages/amsp`, `packages/web-plugin`, `packages/web`, `packages/cli`
- **PR:** [#2609](https://github.com/Prism-Shadow/penguin-harness/pull/2609)

[English](2026-12-30-hook-views.md)

- 停止钩子在 `output` 里写入 `notice`，即可向读者说明情况：Web App 在回复下方单独用一行 Markdown 显示，命令行打印它，消息渠道把它作为单独一条消息发出，「只发最终回复」的绑定也会发送。模型看不到它。
- **插件可以绘制这一行。** 新插槽 `ChatModule.hookViews` 为某个名字的钩子接收一个组件。组件得到整个 `output` 和所在的对话，并可以把文字填入输入框。运行时加载的插件同样可以使用该插槽。
- 没有插件绘制，或其组件出错时，显示 `notice`。
