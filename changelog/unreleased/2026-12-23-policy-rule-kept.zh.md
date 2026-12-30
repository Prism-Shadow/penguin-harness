# 保存安全策略时保留没有正则表达式的规则

- **Date:** 2026-12-23
- **Type:** fix
- **Scope:** `core`, `project`, `web`, `docs`
- **PR:** [#2336](https://github.com/Prism-Shadow/penguin-harness/pull/2336)

[English](2026-12-23-policy-rule-kept.md)

手写的命令策略规则如果漏写或拼错 `pattern`，就不拦截任何命令。Project 设置的安全策略标签页会指出这条规则，但只要在该标签页保存过一次（包括拨动策略开关），它就会从 Project 配置文件中消失。现在它会原样留在文件里，标签页也会说明这一点。

## 细节

- 规则在列表中的序号不变。在文件中删除它，或在标签页上新增一条同名规则后，它才会消失；原本就有的同名有效规则不会替换它。
- 策略在读取之后被改动过（在文件中或在另一个页面上）时，标签页不再直接覆盖它。拨动开关会保留当时的规则；保存列表时会提示没有保存并保留修改，再次保存才会替换策略。回到窗口时，如果没有正在进行的修改，会显示当前的策略；保存之前发出的读取不会被采用，刚拨动的开关会保持原样。
- API：`GET …/command-policy` 带有 `revision`。PUT 传回旧的 `revision` 会被拒绝（`409` `command_policy_changed`）。
- 仅有这类规则时，保存按钮不再可用。`rules` 不是列表时，标签页会说明保存将替换它。
- 策略关闭时，关于配置文件的说明不再随规则列表一起变淡。
- 审批模式无法识别时，服务器日志会说明哪里有误，以及改用 `always-ask`。此前 `default_chat = "always-ask"` 被记为“没有指明审批模式”。
- Core：新增 `withRulesLackingPattern`；`reportUnreadApprovalMode` 改为接收 `[default_chat]` 块。
