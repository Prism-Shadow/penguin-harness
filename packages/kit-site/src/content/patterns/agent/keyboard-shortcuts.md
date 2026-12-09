## Summary

A shortcut is learned where its action is: the menu item, the tooltip or the button shows it. Keys are written the way the platform writes them, ⌘ on macOS and Ctrl elsewhere. A single-letter key works only where nothing is being typed, and can be turned off. A shortcut never takes a key that the browser, the editor or the terminal already uses. Every shortcut is listed in one place, opened with the ? key.

**Use when**

- An action is used many times a day: start a session, search, stop a run, approve, jump to the next approval.

**Don’t use when**

- The action is rare or destructive: a shortcut makes a mistake one key away. Leave it in its menu.
- A field captures keys the person types (a terminal, an editor, the composer): those keys belong to the field.

## Components used

- [Kbd](/docs/components/kbd) and `KbdGroup`: keys in a tooltip, a button or the shortcut list.
- `DropdownMenuShortcut` in a [Dropdown menu](/docs/components/dropdown-menu): keys in a menu item.
- [Tooltip](/docs/components/tooltip): the name and keys of an icon-only control.
- `formatHotkey` from [Hotkey input](/docs/components/hotkey-input): turns a stored `"shift+mod+o"` into the platform’s keys, in the stored order (⇧ ⌘ O on macOS, Shift Ctrl O elsewhere).
- [Command](/docs/components/command) or a [Dialog](/docs/components/dialog): the list of every shortcut.

## States

| Scope | Works when | Examples |
|---|---|---|
| Global | Anywhere in the app, also while typing | ⌘K search, ⇧⌘O new session |
| View | The focus is in that view and not in a text field | J next approval, Y allow, N deny |
| Field | The focus is in that field | Enter send, ⇧Enter new line, Esc clear |
| Running agent | A run is active in the session | Esc stop the run |

## Behaviour rules

1. Show the shortcut beside its action: `DropdownMenuShortcut` in a menu item, `Kbd` in the tooltip of an icon-only control, `Kbd` inside a pill or button that has one. Never only in the docs.
2. Write keys for the platform with `formatHotkey`: ⌘ on macOS, Ctrl on Windows and Linux. It keeps the stored order, so store modifiers in Apple’s order, ⌃ ⌥ ⇧ ⌘ (`shift+mod+o` shows ⇧⌘O). On macOS show the symbols with no separator; elsewhere join the keys with a plus (“Shift+Ctrl+O”).
3. A global shortcut uses a modifier (⌘ or Ctrl, with ⇧ or ⌥ if needed). A single key (a letter, a digit, ?) works only while the focus is not in a text field, an editor or a terminal.
4. Let the person turn single-key shortcuts off (WCAG 2.1.4 Character Key Shortcuts).
5. Never take a key the browser, the OS, the editor or the terminal already uses: ⌘N, ⌘W, ⌘T, ⌘Q, ⌘L, ⌘R, ⌘U and ⌘, in the browser; Ctrl+C, Ctrl+D and Ctrl+Z in a terminal; ⌘P and ⌘F where the editor has them. Stop a run with Esc, not Ctrl+C.
6. Escape closes the innermost thing first: a menu, then a popover, then a dialog, then stops a run. One press does one thing.
7. List every shortcut in one place, grouped by scope, opened with ? (when the focus is not in a text field) and from the Help menu.
8. If the person rebinds a shortcut, show the new keys everywhere the old ones were.
9. Give the action’s element `aria-keyshortcuts` with the keys, and hide the `Kbd` from screen readers when the label already has them.
10. Don’t show key hints on touch-only devices.

## Copy

| Moment | en | zh |
|---|---|---|
| Menu item | New session ⇧⌘O | 新建会话 ⇧⌘O |
| Tooltip | Plan mode ⇧Tab | 计划模式 ⇧Tab |
| Next approval | 2 waiting for approval J | 2 项待审批 J |
| Stop | Stop the run · Esc | 停止运行 · Esc |
| List title | Keyboard shortcuts | 快捷键 |
| List hint | All shortcuts ? | 全部快捷键 ? |
| Setting | Single-key shortcuts | 单键快捷键 |

## References

- GitHub Primer, [Keyboard shortcuts](https://primer.style/accessibility/patterns/keyboard-shortcuts/): showing shortcuts in context, the ? dialog, avoiding conflicts, single-key shortcuts that can be turned off.
- Apple Human Interface Guidelines, [Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards): standard shortcuts not to reassign, the order of modifier symbols.
- WCAG 2.2, [Character Key Shortcuts](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html).
- Claude Code, [Interactive mode](https://code.claude.com/docs/en/interactive-mode): Esc to interrupt a run.
