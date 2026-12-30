# Keyboard shortcuts

Show each shortcut beside its action, and never take a key the browser or terminal owns.

1. In the menu item
2. In the tooltip
3. A single key, only where nothing is typed
4. Every shortcut, one key away

## Guidelines

- Show the shortcut beside its action: in the menu item, the tooltip or the button.
- Write the platform’s keys: ⌘ on macOS, Ctrl on Windows and Linux.
- Use a single-letter key only where nothing is typed.
- Never take a key the browser acts on first, or one the terminal needs.
- List every shortcut in one place, opened with the ? key.

## Do and don’t

**Do**

Esc stops the run; the terminal keeps Ctrl+C.
**Don’t**

Ctrl+C in the terminal stops the agent instead of the dev server.

## Related

- [Kbd](../kbd.md)
- [Dropdown menu](../dropdown-menu.md)
- [Tooltip](../tooltip.md)
- [Hotkey input](../hotkey-input.md)
- [Tool approval](../flows/tool-approval.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A shortcut is learned where its action is: the menu item, the tooltip or the button shows it. Keys are written the way the platform writes them, ⌘ on macOS and Ctrl elsewhere. A single-letter key works only where nothing is being typed, and can be turned off. A shortcut never takes a key the browser acts on first or one the terminal needs, and takes a key the browser leaves to the page only for a frequent action. Every shortcut is listed in one place, opened with the ? key.

**Use when**

- An action is used many times a day: start a session, search, stop a run, approve, jump to the next approval.

**Don’t use when**

- The action is rare or destructive: a shortcut makes a mistake one key away. Leave it in its menu.
- A field captures keys the person types (a terminal, an editor, the composer): those keys belong to the field.

### Components used

- [Kbd](../kbd.md) and `KbdGroup`: keys in a tooltip, a button or the shortcut list.
- `DropdownMenuShortcut` in a [Dropdown menu](../dropdown-menu.md): keys in a menu item.
- [Tooltip](../tooltip.md): the name and keys of an icon-only control.
- `formatHotkey` from [Hotkey input](../hotkey-input.md): turns a stored `"alt+mod+s"` into the platform’s keys, in the stored order (⌥ ⌘ S on macOS, Alt Ctrl S elsewhere).
- [Command](../command.md) or a [Dialog](../dialog.md): the list of every shortcut.

### States

| Scope | Works when | Examples |
|---|---|---|
| Global | Anywhere in the app, also while typing | ⌥⌘S search, ⌥⌘N new session, ⌘B sidebar (not in rich text, which keeps bold) |
| View | The focus is in that view and not in a text field | J next approval, Y allow, N deny |
| Field | The focus is in that field | Enter send, ⇧Enter new line, Esc clear |
| Running agent | A run is active in the session | Esc stop the run |

### Behaviour rules

1. Show the shortcut beside its action: `DropdownMenuShortcut` in a menu item, `Kbd` in the tooltip of an icon-only control, `Kbd` inside a pill or button that has one. Never only in the docs.
2. Write keys for the platform with `formatHotkey`: ⌘ on macOS, Ctrl on Windows and Linux. It keeps the stored order, so store modifiers in Apple’s order, ⌃ ⌥ ⇧ ⌘ (`alt+mod+s` shows ⌥⌘S). On macOS show the symbols with no separator; elsewhere join the keys with a plus (“Alt+Ctrl+S”, in the stored order).
3. A global shortcut uses a modifier (⌘ or Ctrl, with ⇧ or ⌥ if needed). A single key (a letter, a digit, ?) works only while the focus is not in a text field, an editor or a terminal.
4. Let the person turn single-key shortcuts off (WCAG 2.1.4 Character Key Shortcuts).
5. Never take a key the browser acts on before the page sees it (⌘N, ⌘W, ⌘T, ⌘Q, ⌘1–9, Ctrl+Tab), or one a focused terminal needs (Ctrl+C, Ctrl+D, Ctrl+Z). A key the browser leaves to the page (⌘K, ⌘J, ⌘P, ⌘F) takes over that browser function, so take one only for a frequent action, and give the desktop app the shorter key when the web app can’t have it (search: ⌥⌘S on the web, ⌘K in the desktop app). Stop a run with Esc, not Ctrl+C.
6. Escape closes the innermost thing first: a menu, then a popover, then a dialog, then stops a run. One press does one thing.
7. List every shortcut in one place, grouped by scope, opened with ? (when the focus is not in a text field) and from the Help menu.
8. If the person rebinds a shortcut, show the new keys everywhere the old ones were.
9. Give the action’s element `aria-keyshortcuts` with the keys, and hide the `Kbd` from screen readers when the label already has them.
10. Don’t show key hints on touch-only devices.

### Copy

| Moment | en | zh |
|---|---|---|
| Menu item | New chat ⌥⌘N | 新建对话 ⌥⌘N |
| Tooltip | Toggle sidebar ⌘B | 切换侧边栏 ⌘B |
| Next approval | 1 waiting for approval J | 1 项待审批 J |
| Stop | Stop the run · Esc | 停止运行 · Esc |
| List title | Keyboard shortcuts | 快捷键 |
| List hint | All shortcuts ? | 全部快捷键 ? |
| Setting | Single-key shortcuts | 单键快捷键 |
