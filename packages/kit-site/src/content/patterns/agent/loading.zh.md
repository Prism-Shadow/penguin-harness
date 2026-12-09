## 概述

等待显示多少，取决于它会持续多久。不到 1 秒，什么都不显示：一闪而过的加载指示反而让产品显得更慢。1 到 3 秒，在内容将出现的位置画骨架屏，或者在触发操作的控件里放一个 Spinner。超过 3 秒，显示进度，并说明正在做什么。超过 10 秒，让用户可以离开，完成后再告知。无论显示什么，都要预留内容将占据的空间。

**适用于**

- 内容、页面或面板正在加载。
- 用户发起的操作还没有完成。

**不适用于**

- Agent 正在处理一轮对话：对话用自己的部件表现（[Message](/docs/components/message)、[Tool](/docs/components/tool)、[Reasoning](/docs/components/reasoning)）。
- 等待以出错告终：见[服务降级](/patterns/degraded-service)。

## 用到的组件

- [骨架屏 Skeleton](/docs/components/skeleton)：与内容形状一致的占位。
- [Spinner](/docs/components/spinner)：放在按钮、行或输入框附加区里，表示操作进行中。
- [进度条 Progress](/docs/components/progress)：已知总量时使用，配 `ProgressLabel` 和 `ProgressValue`。
- [分阶段进度 Staged progress](/docs/components/staged-progress)：有明确步骤的任务。
- [Toast](/docs/components/toast)：用户离开后任务完成时的通知。

## 状态

| 等待时长 | 显示什么 | 位置 |
|---|---|---|
| 1 秒内 | 什么都不显示 | — |
| 1–3 秒，内容 | 与即将出现的内容形状一致的骨架屏 | 内容所在的位置 |
| 1–3 秒，操作 | Spinner，文字改为「正在…」 | 触发操作的控件里 |
| 3–10 秒 | 进度（数量或步骤），加一行说明正在做什么 | 原位 |
| 10 秒以上 | 进度、能估算时给出剩余时间，以及离开的方式（在后台运行） | 原位；完成时发 Toast |
| 完成 | 内容本身 | 原位，不加动画 |

## 行为规则

1. 显示任何加载指示之前先等 1 秒。内容先到了，就什么都不显示。一旦显示，至少保留 500 毫秒，避免闪烁。
2. 布局已知的内容（列表、表格、卡片），画形状和高度都一致的 `Skeleton`。布局未知的内容，在预留的空间里居中放一个 Spinner。
3. 操作进行中，把 `Spinner` 放进触发它的控件里（`data-icon="inline-start"`），文字改为「正在保存…」，只禁用这个控件，页面其余部分照常可用。
4. 不要用带 Spinner 的遮罩盖住页面、表单或面板。
5. 超过 3 秒时，总量已知就显示 `Progress`，写明已完成和剩余多少（「3,000 个文件中的 1,240 个」）；任务有明确步骤就用 `StagedProgress`。再加一行说明正在做什么（「正在为工作区建立索引」）。
6. 超过 10 秒时，提供离开的方式（「在后台运行」），任务继续执行。完成后用一条可以打开结果的 Toast 告知用户。
7. 加载期间预留内容的空间，内容到来时下方的东西不移动（DESIGN.md §Density and spacing）。
8. 加载区域设置 `aria-busy="true"`，结果通过 `role="status"` 区域播报一次；Spinner 本身是 `role="status"`，名称为「加载中」。
9. 骨架屏的闪烁不超过它所代表的等待时间；开启减弱动态效果时，骨架屏保持静止。
10. 超过 3 秒后，不要只写「请稍候」或「加载中…」，要说明正在做什么。

## 文案

| 场景 | en | zh |
|---|---|---|
| 操作进行中 | Saving… | 正在保存… |
| 有总量的任务 | 1,240 of 3,000 files | 3,000 个文件中的 1,240 个 |
| 正在做什么 | Indexing the workspace | 正在为工作区建立索引 |
| 剩余时间 | About 4 minutes left | 大约还需 4 分钟 |
| 离开 | Run in background | 在后台运行 |
| 离开后完成 | Indexing finished · Open | 索引已完成 · 打开 |

## 参考

- Carbon Design System，[Loading](https://carbondesignsystem.com/patterns/loading-pattern/)：骨架屏、操作的内联加载、整个视图的加载指示。
- GitHub Primer，[Loading](https://primer.style/product/ui-patterns/loading/)：按等待时长划分（1 秒内不显示，1–3 秒不确定进度，3–10 秒确定进度，10 秒以上转为后台任务）。
- Material Design 3，[Loading indicator](https://m3.material.io/components/loading-indicator/guidelines) 与 [Progress indicators](https://m3.material.io/components/progress-indicators/guidelines)：短等待用不确定进度，已知总量时用确定进度。
- Nielsen Norman Group，[Response times: the 3 important limits](https://www.nngroup.com/articles/response-times-3-important-limits/)。
