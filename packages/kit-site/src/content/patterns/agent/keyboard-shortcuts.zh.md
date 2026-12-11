## 概述

快捷键在操作所在的地方学会：菜单项、工具提示或按钮上直接显示它。按键按平台的写法显示，macOS 上是 ⌘，其他平台是 Ctrl。单键快捷键只在没有输入文字时生效，并且可以关闭。快捷键绝不占用浏览器会先处理的键或终端要用的键；浏览器留给页面的键，只给常用操作。所有快捷键集中列在一处，按 ? 键打开。

**适用于**

- 一天要用很多次的操作：新建会话、搜索、停止运行、批准、跳到下一个审批。

**不适用于**

- 很少用或有破坏性的操作：快捷键会让失误只差一次按键。把它留在菜单里。
- 会捕获用户按键的区域（终端、编辑器、输入框）：那些按键属于该区域。

## 用到的组件

- [Kbd](/docs/components/kbd) 与 `KbdGroup`：工具提示、按钮和快捷键列表里的按键。
- [下拉菜单 Dropdown menu](/docs/components/dropdown-menu) 里的 `DropdownMenuShortcut`：菜单项里的按键。
- [工具提示 Tooltip](/docs/components/tooltip)：只有图标的控件的名称和按键。
- [Hotkey input](/docs/components/hotkey-input) 导出的 `formatHotkey`：把存储的 `"alt+mod+s"` 按平台转成按键，顺序与存储时相同（macOS 上是 ⌥ ⌘ S，其他平台是 Alt Ctrl S）。
- [命令面板 Command](/docs/components/command) 或[对话框 Dialog](/docs/components/dialog)：全部快捷键的列表。

## 状态

| 范围 | 何时生效 | 示例 |
|---|---|---|
| 全局 | 应用内任何地方，输入文字时也生效 | ⌥⌘S 搜索、⌥⌘N 新建会话、⌘B 侧边栏（富文本里留给加粗） |
| 视图 | 焦点在该视图内且不在文本框里 | J 下一个审批、Y 允许、N 拒绝 |
| 字段 | 焦点在该字段里 | Enter 发送、⇧Enter 换行、Esc 清空 |
| 运行中的 Agent | 会话里有正在进行的运行 | Esc 停止运行 |

## 行为规则

1. 在操作旁边显示快捷键：菜单项里用 `DropdownMenuShortcut`，只有图标的控件在工具提示里用 `Kbd`，带快捷键的胶囊按钮或按钮里也用 `Kbd`。不要只写在文档里。
2. 用 `formatHotkey` 按平台显示按键：macOS 上是 ⌘，Windows 和 Linux 上是 Ctrl。它保持存储时的顺序，所以修饰键要按 Apple 的顺序 ⌃ ⌥ ⇧ ⌘ 存储（`alt+mod+s` 显示为 ⌥⌘S）。macOS 上符号之间不加分隔符；其他平台用加号连接（「Alt+Ctrl+S」，即存储时的顺序）。
3. 全局快捷键要带修饰键（⌘ 或 Ctrl，必要时加 ⇧ 或 ⌥）。单个按键（字母、数字、?）只在焦点不在文本框、编辑器或终端里时生效。
4. 让用户可以关闭单键快捷键（WCAG 2.1.4 Character Key Shortcuts）。
5. 绝不占用浏览器会在页面之前处理的按键（⌘N、⌘W、⌘T、⌘Q、⌘1–9、Ctrl+Tab），也不占用聚焦的终端要用的按键（Ctrl+C、Ctrl+D、Ctrl+Z）。浏览器留给页面的按键（⌘K、⌘J、⌘P、⌘F）一旦占用，就会顶替浏览器原来的功能，所以只给常用操作；网页版用不了的短按键留给桌面应用（搜索：网页版 ⌥⌘S，桌面应用 ⌘K）。停止运行用 Esc，不用 Ctrl+C。
6. Esc 先关闭最里层的东西：先是菜单，然后是弹出层，然后是对话框，最后才是停止运行。按一次只做一件事。
7. 所有快捷键按范围分组，集中列在一处，可以按 ?（焦点不在文本框里时）或从「帮助」菜单打开。
8. 用户重新绑定快捷键后，原来显示旧按键的地方都改为显示新按键。
9. 给操作所在的元素设置 `aria-keyshortcuts`；标签已经包含按键时，对屏幕阅读器隐藏 `Kbd`。
10. 纯触屏设备上不显示按键提示。

## 文案

| 场景 | en | zh |
|---|---|---|
| 菜单项 | New session ⌥⌘N | 新建会话 ⌥⌘N |
| 工具提示 | Toggle sidebar ⌘B | 切换侧边栏 ⌘B |
| 下一个审批 | 1 waiting for approval J | 1 项待审批 J |
| 停止 | Stop the run · Esc | 停止运行 · Esc |
| 列表标题 | Keyboard shortcuts | 快捷键 |
| 列表入口 | All shortcuts ? | 全部快捷键 ? |
| 设置项 | Single-key shortcuts | 单键快捷键 |

## 参考

- GitHub Primer，[Keyboard shortcuts](https://primer.style/accessibility/patterns/keyboard-shortcuts/)：在上下文中显示快捷键、? 打开的列表、避免冲突、可关闭的单键快捷键。
- Apple Human Interface Guidelines，[Keyboards](https://developer.apple.com/design/human-interface-guidelines/keyboards)：不应重新分配的标准快捷键、修饰键符号的顺序。
- WCAG 2.2，[Character Key Shortcuts](https://www.w3.org/WAI/WCAG22/Understanding/character-key-shortcuts.html)。
- Claude Code，[Interactive mode](https://code.claude.com/docs/en/interactive-mode)：用 Esc 中断运行。
