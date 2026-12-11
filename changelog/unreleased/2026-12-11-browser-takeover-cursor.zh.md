# 看得见 Agent 的鼠标，从页面上的提示接管

- **Date:** 2026-12-11
- **Type:** feature
- **Scope:** `web`, `ui`, `server`
- **PR:** [#2166](https://github.com/Prism-Shadow/penguin-harness/pull/2166)

[English](2026-12-11-browser-takeover-cursor.md)

Agent 操作内置浏览器时，它的鼠标指针现在画在页面上，一眼就能看到。页面内容上方不再常驻「接管」按钮；指针移到页面上时，会浮出提示说明 Agent 正在操作，并带有「接管」。

## 细节

- **Agent 光标。** 与系统指针同形的深色箭头，带浅色描边，在任何网站上都看得清；旁边的标签写着 **Agent** 和它在做什么（「Agent 点击页面」/ "Agent clicking"）。从 Agent 这一轮开始就显示：第一次移动前停在页面中央，即 Agent 指针的起点；之后按每段移动的节奏跟随，点击时从箭头尖扩散一圈。开启减少动态效果时直接跳到每段移动的终点。你接管时光标消失，交还后重新出现。
- **遮罩。** Agent 占用的页面上，指针显示为「禁止」。指针移到页面上（或用 Tab 把焦点移进来）时，页面顶部居中浮出提示「Agent 正在操作此页面」/ "An agent is operating this page" 与**接管**，指针移开即隐去；在页面上按下时提示再弹出一次。
- **接管即停下进行中的操作。** 接管时正在进行的操作会在下一次点击、按键或滚动之前停下，以 `user_in_control` 失败，与 Agent 之后的命令一样；松开按键或鼠标仍会送达，不会留下按住的键。
- **共享 UI。** 光标（`AgentCursor`、`placeAgentCursor`）与遮罩（`DrivingShield`）是 UI 包的模块，组件库新增「Agent 操作」页。光标的颜色是新的 `agent-cursor` Token 组（`--ui-agent-cursor-ink`、`-edge`、`-shadow`、`-drop`），在每个内置主题与模式下都相同；未声明它们的主题包沿用 Frost 的值。
- **你自己的 Chrome** 仍用卡片与扩展弹窗里的按钮：页面在 Chrome 里，应用不在其上绘制。进行中操作的停止同样适用。
