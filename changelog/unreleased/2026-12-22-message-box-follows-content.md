# The message box follows what you write, and can be opened for long writing

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `web`, `kit`, `library/session`, `library/agent`, `library/model`

[中文版](2026-12-22-message-box-follows-content.zh.md)

The message box is one low line until you write more or attach a file. Then the text takes the full width and the buttons move under it. An icon at the top right opens the box over the whole conversation, for long writing; press it again, press Escape or send, and it folds back with everything kept. Scrolling through a conversation no longer changes the box.

## Details

- Under the box, one quiet row says where the message goes and what answers it: the Agent, the folder, the machine, the permission, the model with its thinking level, and how full the context is. Press one to open it. The Agent opens its page, and the folder opens in Files.
- The permission and the model moved from the box to this row. Skills are in the "+" menu, and `/` still finds them.
- When the conversation is narrow, words give way to their icons one at a time. The context gauge is never cut, and a shortened name shows whole when you point at it. The name shows under the row, so it covers nothing you type or press.
- After you pick a model or a permission with the mouse, what you type next goes into the message. Before, it went nowhere until you pressed the box again.
- A machine that is out of reach shows a warning and says so in words.
- The hint in the empty box has shorter forms, so it is no longer cut in the middle of a word.
- Pictures and files stand above the text, each with a × on its corner.
- The list of skills can be used from the keyboard: Down and Up move through it, and Enter picks. A subagent's box has the same list on a button of its own.
- Finding text in the conversation folds an open box back, so that you see what is found.
- A tooltip anywhere in the app no longer gets in the way of a click: you can press what lies under it.

### For kit users

- `PromptInput` takes `inline`, `expanded`, `defaultExpanded` and `onExpandedChange`. `PromptInputTextarea` takes `hints`.
- New: `PromptInputExpand`, the button that opens the box, `PromptInputDetails`, the row under it, and `PromptInputDetailsHint`, the tooltip of an item in that row.
- `PromptInputDock` holds the composer at the foot of a page that scrolls. Set `data-prompt-input-room` on the column around both.
- Removed: `PromptInputStack`, `PromptInputPills` and `PromptInputExtras`. Use `PromptInput variant="raised" inline` with `PromptInputDetails` under it.
- `PopoverContent` takes an `anchor`, and `TooltipContent` a `collisionPadding` and a `collisionAvoidance`. A tooltip lets the pointer through to what it lies over.
- An `Alert` with an action and no title is one line where it fits, as a banner is.
