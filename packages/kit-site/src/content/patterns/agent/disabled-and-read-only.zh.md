## 概述

用户暂时用不了的控件要禁用，并在旁边说明原因，以及怎样才能用。用户永远用不了的控件直接隐藏。不能修改的值不要做成变灰的字段：把它显示为文字，保持正常对比度，可以选中，并提供复制。状态文字是信息，永远不变灰。

**适用于**

- 控件依赖用户可以改变的条件：要先停止运行、要先填写某个字段、要先升级套餐。
- 显示用户能读但不能改的值：ID、路径、由管理员或系统设定的值。

**不适用于**

- 表单因缺少输入而不能提交：提交按钮保持可用（[表单](/patterns/forms)第 9 条）。
- 操作在等用户审批：见[工具审批](/patterns/tool-approval)。

## 用到的组件

- 设置了 `disabled` 的[按钮 Button](/docs/components/button)、[Select](/docs/components/select)、[输入框 Input](/docs/components/input) 等控件。
- [字段 Field](/docs/components/field)：禁用控件下方写原因的 `FieldDescription`；给 Field 加 `data-disabled`，标签会一起变淡。
- [复制按钮 Copy button](/docs/components/copy-button)：放在只读值旁边。
- [截断 Truncate](/docs/components/truncate)：很长的只读路径或 ID，从中间截断。
- [工具提示 Tooltip](/docs/components/tooltip)：只有图标、旁边放不下一行字的控件，用它说明原因。

## 状态

| 情况 | 外观 | 屏幕阅读器 | 原因 |
|---|---|---|---|
| 可用 | 正常 | 读出 | — |
| 改一处即可用 | 50% 不透明度，无悬停效果 | 读出为不可用，并通过 `aria-describedby` 关联原因 | 旁边的一行字 |
| 这个人永远用不了 | 不渲染 | 不读出 | — |
| 只读的值 | 正常对比度的文字，可选中，带复制 | 读出 | 不明显时才写（「由管理员设置」） |
| 操作进行中 | 控件自己的 Spinner | 读出 | 「正在…」形式的文字 |

## 行为规则

1. 用户永远用不了的控件（没有权限、当前套餐不含、当前平台不支持）不渲染。以第一条匹配的为准：永远用不了 → 隐藏；改一处即可用 → 禁用；否则 → 可用。
2. 改一处就能用的控件要禁用，并在旁边写明原因，说清怎样才能用：「停止运行后才能更换模型」。用 `aria-describedby` 把原因关联到控件上。
3. 只有图标、旁边放不下一行字的控件，在工具提示里写原因：「上传图片 · 当前模型不支持」。让它保持可聚焦（`focusableWhenDisabled`），键盘也能看到工具提示。
4. 不要因为缺少输入或输入有误而禁用表单的提交按钮；让它提交，再显示错误。
5. 不能修改的值显示为正常对比度的文字，而不是禁用的输入框。保持可选中，并在旁边提供 `CopyButton`。
6. ID、路径和密钥用等宽字体；很长时用 `Truncate position="middle"` 从中间截断，保留结尾。
7. 只有在不明显时，才说明值为什么只读：「由管理员设置」「来自 `penguin.config.ts`」。
8. 整个页面处于只读模式时（已归档的会话、只读权限），用一条横幅说明，页面上的控件直接隐藏，不要逐个禁用。
9. 状态文字和状态徽标永远不变灰：状态是信息，不是控件（DESIGN.md §Focus and state）。
10. 禁用就是 50% 不透明度，没有悬停效果，不响应指针。不要另造一种外观。

## 文案

| 场景 | en | zh |
|---|---|---|
| 要先停止 | Stop the run to change the model. | 停止运行后才能更换模型。 |
| 需要升级套餐 | Available on the Team plan. · Compare plans | 团队套餐可用。 · 比较套餐 |
| 需要先填别的字段 | Choose a machine first. | 请先选择机器。 |
| 由他人设定 | Set by your admin | 由管理员设置 |
| 只读页面 | This session is archived. Restore it to continue. · Restore | 这个会话已归档，恢复后才能继续。 · 恢复 |
| 复制 | Copy session ID | 复制会话 ID |

## 参考

- Carbon Design System，[Disabled states](https://carbondesignsystem.com/patterns/disabled-states/) 与 [Read-only states](https://carbondesignsystem.com/patterns/read-only-states-pattern/)：禁用、只读与隐藏的区别，以及为什么需要阅读的值不能禁用。
- GitHub Primer，[Forms](https://primer.style/product/ui-patterns/forms/)：避免禁用提交按钮。
- WCAG 2.2，[Contrast (Minimum)](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html)：禁用的控件不受对比度要求约束，所以需要阅读的值不能禁用。
