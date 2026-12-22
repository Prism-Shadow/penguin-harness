# Agent 写应用时，会被告知页面里哪里不对

- **Date:** 2026-12-22
- **Type:** feature
- **Scope:** `workbench`, `cli`, `ui-rules`, `plugins`

[English](2026-12-22-page-hints-for-agents.md)

每次保存后，服务器会用界面规则读一遍工作台的页面，把结果写到 Agent 本来就会看的地方：`.build/status.json` 的 `hints`。每一行写明文件、行号、对屏幕前的人有什么问题，以及该改成什么。`penguin plugin build` 也会为包里的工作台打印同样的内容。这样 Agent 不必事先知道规则，做出的应用在每个主题下都能看清，也能用键盘操作。

## 细节

- 最严重的排在最前；同一个问题出现在多处时合成一行并写明次数；全部内容不超过 1,800 个字符。页面没有问题时什么都不写。
- 页面加载不变慢：加载请求答复之后、没有其他加载在运行时才开始检查，检查中途会让出线程；`ui/` 下没有改动时不重复检查。检查完成之前，状态文件的 `pending` 会说明还在进行。
- 这些提示不会让任何事情失败，包括加载、构建和 Skill 自带的检查。`WorkbenchInfo` 用 `pageHints` 携带它们，与加载本身的 `hints` 分开；后者会显示给用户。
- 有意为之的写法，在上一行加一条写明理由的注释（`ui-allow <规则>: <理由>`），同一条提示就不再出现。`penguin-plugin` Skill 和每个工作台的 `.harness/README.md` 都写了用法。
- Agent 会听到哪些规则，由一张表决定：`library/ui-rules/src/rules/switches.ts`。每条规则起初都是 `report`，只给人看；等它给出的改法在真实应用上试过、看过，才改成 `on`；`off` 表示不再运行。
