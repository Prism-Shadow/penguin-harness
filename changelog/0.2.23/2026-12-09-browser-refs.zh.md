# Agent 浏览器的 scan 给出元素引用，缺省只读取视口

- **Date:** 2026-12-09
- **Type:** feature
- **Scope:** `browser-automation`, `docs`
- **PR:** [#2111](https://github.com/Prism-Shadow/penguin-harness/pull/2111)

[English](2026-12-09-browser-refs.md)

`penguin browser scan` 为每个可交互元素（链接、按钮、输入框、控件）和每个地标元素（导航、表单、对话框、菜单、框架）标一个短引用：`<button>[@12]Search</button>`、`[@13]<input name="q">`，加 `--text` 时为 `[@13] [INPUT …]`。`click @12`、`type @13 '<文字>'`、`wait @12` / `wait --gone @12` 与 `scan --within @7` 凡接受选择器处都接受引用。引用登记在标签页隔离世界里的 WeakMap 中，不向页面写入任何内容。

- 只要元素还在页面上，无论页面怎样重新渲染，引用在多次 `scan` 之间始终指向它，开放的 Shadow Root 与同源框架里的元素也一样。编号只增不减：服务端把迄今发出的最大引用交给每次 `scan`，因此被替换的元素或先前文档的引用永远不会指向别的元素。元素已消失时再用其引用会报 422 `ref_stale`，并提示重新 `scan`；`wait --gone` 把这种情况视为已消失。`ref_unsupported` 错误随之取消。
- `scan` 缺省只读取视口：完全在视口上方或下方的子树不输出，最后一行（JSON 中为 `offscreen`）注明那里还有多少个可交互元素，例如 `… 视口下方还有 37 个可交互元素，上方还有 4 个：滚动过去，或用 scan --full 读取整页`。视口内的列表只在超出预算（缺省 12,000 个字符）时才折叠。`--full` 照旧读取整页（35,000 个字符，长列表折叠）；`--within <@引用|选择器>` 完整读取一个元素的子树（35,000 个字符）。HTTP 路由相应接受 `full` 与 `within`。
- 收起的菜单或对话框（`dialog`、`[popover]`、`menu` / `listbox` / `dialog` 角色，或带下拉类名且含控件的元素）不再被丢弃，而是保留为一个标有 `hidden` 的元素，其文字给出它的名称与前几项，每次 `scan` 至多 40 个；它带有引用，可用 `wait @N` 等它展开。`scan` 也保留 `aria-haspopup` 属性。
- Skill 要求 Agent 优先使用引用而非选择器，并说明视口提示行、`--within` 与收起的菜单；CLI 帮助及其中文文案、CLI 与内置浏览器文档都补充了引用与 `scan` 的范围。
