## 概述

用户在需要某个功能时才会去学它，而不是提前。首次运行时，告诉用户从哪里开始，并给几个可以直接试的例子。新功能带「新」标记，直到第一次被打开。需要解释一句的功能，在它旁边讲一句话，只讲一次，点「知道了」后永久关闭。不用导览接管页面，同一时间最多只显示一个提示。

**适用于**

- 用户第一次打开产品，或者打开一个还没有内容的视图。
- 某个功能是用户上次访问后新增的，或者很容易被忽略。

**不适用于**

- 视图因为其他原因是空的（无结果、全部处理完）：见[空状态](/patterns/empty-states)。
- 用户必须先完成设置才能使用（连接 Provider）：那是首次运行视图里的表单，见[表单](/patterns/forms)。
- 发布新版本的公告：在「帮助」菜单里链接到更新日志，不要放在页面上。

## 用到的组件

- [空状态 Empty](/docs/components/empty) 与 [Suggestions](/docs/components/suggestions)：首次运行视图，附可以尝试的提示词。
- `variant="info"` 的[徽标 Badge](/docs/components/badge)：新控件上的「新」。
- [弹出层 Popover](/docs/components/popover)：功能旁边的提示，带链接和「知道了」。
- [按钮 Button](/docs/components/button)：「知道了」，是永久关闭提示的唯一方式。

## 状态

| 时机 | 显示什么 | 直到 |
|---|---|---|
| 首次运行 | 从哪里开始：一个操作，加 3 到 4 条可以尝试的提示词 | 创建了第一个会话 |
| 新功能 | 控件上的「新」标记 | 第一次被打开，或过了 30 天 |
| 不容易发现的功能 | 用户第一次进入该视图时，在功能旁边显示一个提示，只显示一次 | 点「知道了」；或用户用过了这个功能 |
| 已关闭提示 | 不显示 | 在任何设备上都不再出现 |
| 之后 | 文档里有这个功能的说明，「了解更多」链接到那里 | — |

## 行为规则

1. 首次运行时，在内容将要占据的空间里告诉用户从哪里开始：一个操作，加 3 到 4 条可以原样发送的示例提示词。暂时用不到的信息不要索取。
2. 在新功能的控件上放写着「新」的 `Badge variant="info"`，直到用户第一次打开它或过了 30 天。每个视图最多一个控件带这个标记。
3. 需要解释的功能，在控件旁边用锚定在它上面的 `Popover` 讲一句话，附「了解更多」链接和「知道了」。
4. 同一时间最多显示一个提示，每次访问每个视图最多一个。其余的留到以后的访问。
5. 点「知道了」后永久关闭提示，并按账号记住，换一台机器也不会再出现。按 Esc 或点击外部只是暂时关闭。
6. 用户已经用过的功能，不再显示关于它的提示。
7. 不要用逐步走过页面、调暗页面或挡住页面的导览。提示不是模态的，页面照常可用。
8. 用户正在输入、有运行在等待审批，或刚进入视图的头几秒内，不要显示提示（等用户停下来）。
9. 每个提示的内容之后都能在文档里再找到，「了解更多」就链接到那里。工具提示只写控件的名称。
10. 不要解释显而易见的事（「点击发送即可发送」）。如果某个控件要靠提示才能被找到，先考虑换个位置。

## 文案

| 场景 | en | zh |
|---|---|---|
| 首次运行标题 | What should the agent work on? | 要让 Agent 做什么？ |
| 示例提示词 | Fix a failing test | 修复失败的测试 |
| 「新」标记 | New | 新 |
| 提示 | In plan mode the agent proposes a plan before it edits files. | 在计划模式下，Agent 会先提出计划，再修改文件。 |
| 提示链接 | Learn more | 了解更多 |
| 关闭 | Got it | 知道了 |

## 参考

- GitHub Primer，[Feature onboarding](https://primer.style/product/ui-patterns/feature-onboarding/)：在上下文中介绍功能，一次一个，可以永久关闭。
- Carbon Design System，[Empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/)：说明如何开始的首次使用状态。
- Nielsen Norman Group，[Onboarding tutorials vs. contextual help](https://www.nngroup.com/articles/onboarding-tutorials/)：用户会跳过导览，在上下文中的帮助学得更好。
