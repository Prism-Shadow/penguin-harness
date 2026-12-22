# 输入框跟着内容变化，写长文时可以展开

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `kit`, `library/session`, `library/agent`, `library/model`

[English](2026-12-22-message-box-follows-content.md)

输入框平时是一条低矮的横条。写得更多或添加附件后，文字占满整行，按钮移到下面。右上角的图标可以把输入框展开到整个对话区，适合写长文；再按一次、按 Esc 或发送后收回，内容都保留。翻看对话时，输入框不再变化。

## 细节

- 框下面有安静的一行，说明消息发往哪里、由谁回答：Agent、文件夹、机器、权限、带思考等级的模型，以及上下文用了多少。点哪一项就打开哪一项：Agent 打开它的页面，文件夹在文件面板里打开。
- 权限和模型从框里移到了这一行。技能在“+”菜单里，用 `/` 仍然能找到。
- 对话变窄时，文字一次让出一项，只留图标。上下文用量不会被截断；被缩短的名称，指向它就能看到全名。
- 用鼠标选完模型或权限后，接着打的字直接进入消息。以前要先再点一下输入框，否则打的字会丢失。
- 机器连不上时显示警告，并用文字说明。
- 空输入框里的提示有更短的写法，不再从词中间截断。
- 图片和文件排在文字上方，角上各有一个 ×。

### Kit 使用者

- `PromptInput` 新增 `inline`、`expanded`、`defaultExpanded` 和 `onExpandedChange`；`PromptInputTextarea` 新增 `hints`。
- 新增 `PromptInputExpand`（展开输入框的按钮）和 `PromptInputDetails`（框下面的一行）。
- `PromptInputDock` 把输入框放在会滚动的页面底部。在同时包含两者的那一列上设置 `data-prompt-input-room`。
- 移除 `PromptInputStack`、`PromptInputPills` 和 `PromptInputExtras`。改用 `PromptInput variant="raised" inline`，下面放 `PromptInputDetails`。
- `PopoverContent` 可以传 `anchor`。
