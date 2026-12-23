## 概述

表单向用户要几项信息，并在用户提交时统一校验一次。提交之前，表单只负责帮忙：每个字段在提示文字里写明规则，可选字段标出「可选」。提交失败后，每个出错的字段都说明哪里不对、怎么改，焦点移到第一个出错的字段，之后每次修改都会重新校验该字段。用户输入的内容一个字都不会丢。

**适用于**

- 用户输入的值要先校验再保存：添加 Provider、连接机器、设置 Agent。

**不适用于**

- 改了就立即生效的设置（设置页里的开关、选择框）：没有东西要提交，直接保存并显示结果。
- 要说明的是整个页面的状态，而不是某个字段：见[通知](/patterns/notification-hierarchy)。

## 用到的组件

- [字段 Field](/docs/components/field)：`FieldLabel`（可选字段加 `optional`）、写提示文字的 `FieldDescription`、控件下方的 `FieldError`。
- [输入框 Input](/docs/components/input)、[Textarea](/docs/components/textarea)、[Select](/docs/components/select) 等表单控件，出错时设置 `aria-invalid`。
- [提示块 Alert](/docs/components/alert)：超过三个字段出错时，放在表单顶部的汇总。
- [按钮 Button](/docs/components/button)：提交按钮，不因缺少输入而禁用。

## 状态

| 状态 | 显示什么 | 焦点 |
|---|---|---|
| 未填写 | 标签、提示文字、「可选」标记；没有错误 | 用户自己放在哪里就在哪里 |
| 首次提交前输入中 | 不做任何校验 | 不变 |
| 提交后有错误 | 每个出错字段下方显示错误；超过三个时，表单顶部再放一条提示块，把错误逐条列成链接 | 第一个出错的字段（有汇总时在汇总上） |
| 修改中 | 值一旦正确，错误立即消失；仍然不对就更新错误 | 不变 |
| 提交中 | 提交按钮显示 Spinner，文字改为「正在…」；字段仍然可读 | 不变 |
| 服务端拒绝 | 错误放在服务端指出的字段下；没有对应字段的错误放在按钮上方的提示块里 | 该字段或该提示块 |
| 已保存 | 表单关闭，或用一条安静的状态说明已保存 | 下一个合理的位置 |

## 行为规则

1. 字段的规则（格式、范围、单位、之后能否修改）写在控件上方或下方的 `FieldDescription` 里，在用户输入前就能看到。不要只写在占位符里：占位符看着像已填的值，一输入就消失。只有「留空时会怎样」写在占位符里，因为它只在字段为空时才有用。
2. 在可选字段的标签后标出「（可选）」：`<FieldLabel optional>`。必填字段不做标记。如果大多数字段都是可选的，想想它们是否该放在这个表单里。
3. 用户第一次在某个字段里输入时不要校验，失去焦点时也不要校验。提交时校验整张表单。
4. 第一次提交之后，字段每次变化都重新校验，改对了错误就立刻消失。
5. 错误要用用户能懂的话说明哪里不对、怎么改：「请输入 1 到 65535 之间的端口」，而不是「值无效」。不要指责用户（「你输入的……」），也不要道歉。
6. 错误放在对应字段下方（`FieldError`），并给控件设置 `aria-invalid`，让边框变为危险色。标签和已输入的值保持正文颜色。
7. 超过三个字段出错时，再在表单顶部放一条 `Alert`，把每个错误列成指向对应字段的链接，并把焦点移到这条提示上。
8. 否则把焦点移到第一个出错的字段。
9. 提交按钮保持可用。按下它，用户才知道缺了什么。禁用的提交按钮不会给出原因（见[禁用与只读](/patterns/disabled-and-read-only)）。
10. 提交按钮写明动作和对象：「添加 Provider」「连接机器」。不写「提交」或「确定」。
11. 提交过程中，字段留在屏幕上，按钮里显示 Spinner，文字改为「正在添加…」。不要用遮罩挡住表单。
12. 出错后（包括服务端报错）绝不清空用户输入的内容。只有服务端明确说密码或密钥不对时，才可以清空它。

## 文案

| 场景 | en | zh |
|---|---|---|
| 可选标记 | (optional) | （可选） |
| 写明规则的提示 | 2–64 lowercase letters, digits or dashes. Can’t be changed later. | 2–64 位小写字母、数字或连字符，创建后不可修改。 |
| 缺少值 | Enter a name for the machine. | 请填写机器名称。 |
| 超出范围 | Enter a port from 1 to 65535. | 请输入 1 到 65535 之间的端口。 |
| 格式不对 | This key is missing `sk-` at the start. Copy the whole key from the OpenRouter console. | 密钥开头缺少 `sk-`。请从 OpenRouter 控制台复制完整的密钥。 |
| 汇总提示标题 | Fix 4 fields to add the provider | 改好 4 个字段后才能添加 Provider |
| 提交中 | Adding… | 正在添加… |

## 参考

- GitHub Primer，[Forms](https://primer.style/product/ui-patterns/forms/) 与 [Saving](https://primer.style/product/ui-patterns/saving/)：提交时校验，提交按钮保持可用，错误写在字段下方。
- Carbon Design System，[Forms](https://carbondesignsystem.com/patterns/forms-pattern/)：标签与辅助文字、标记可选字段、错误的位置。
- GOV.UK Design System，[Validation](https://design-system.service.gov.uk/patterns/validation/) 与 [Error summary](https://design-system.service.gov.uk/components/error-summary/)：提交时校验、带链接的错误汇总、错误的措辞。
- Nielsen Norman Group，[Placeholders in form fields are harmful](https://www.nngroup.com/articles/form-design-placeholders/)。
