# 基于 Lexical 的对话输入框与渐进式 Markdown 快捷格式

- **Date:** 2026-12-08
- **Type:** feat
- **Scope:** `ui`, `web`

[English](2026-12-08-composer-markdown-highlighting.md)

`ComposerCard` 现采用基于 Meta Lexical（`meta/lexical`）的单层 `contenteditable` 编辑表面，并与底层 `<textarea>` 保持双向状态与选区同步。普通输入、粘贴文本、历史消息回溯及示例填充默认保持原样纯文本（`ParagraphNode` + `TextNode`），不再假设整段输入都是 Markdown，从而避免 `snake_case`、`__dunder__` 标识符、算术表达式及代码片段被误解析。

仅当用户主动键入精选的 Markdown 触发语法（`# `、`> `、`- `、`1. `、`- [ ] `、```` ```lang ````、`**粗体**`、`*斜体*`、`***粗斜体***`、`` `行内代码` ``、`~~删除线~~`、`[文本](链接)`）或使用富文本快捷键（`Ctrl/Cmd+B`、`Ctrl/Cmd+I`）时，`@lexical/markdown` 才会将其就地转换为富文本节点并写入历史栈，随时可通过 `Ctrl/Cmd+Z` 撤销回原始字符。光标定位、选区高亮、自动折行上下移动及中文 IME 组合输入均由浏览器原生处理。
