# PRFC-0017 Session Hooks

[English](PRFC-0017-session-hooks.md)

- Feature Name: `session-hooks`
- Start Date: 2026-12-18
- Category: Harness / Agent

## Summary
[summary]: #summary

Session 在四个点咨询 Agent 的钩子包：`user_prompt`、`pre_tool_use`、`tool_result` 和 `stop`。本文新增 `tool_result`：脚本读取工具返回的结果，可以回答一段文本让模型改读。原文留在 Trace 里，模型读到的文本也留在 Trace 里。

## Motivation
[motivation]: #motivation

一次失败的测试可能返回几百行通过记录，真正有用的只有一行。此后的每次请求，模型都要为这些行再付一次费用。钩子可以在调用执行前拒绝它，却没有办法把结果改短。

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

钩子包在 `hooks.json` 的 `tool_result` 下列出脚本，与已有的钩子点并列。脚本从 stdin 拿到调用和结果，打印 `{ "result": "…" }` 即替换文本，什么都不打印则保持原样。例如，脚本认出测试命令后，去掉通过的行，并写明去掉了多少行。

用户在工具卡片上看到改动后的文本和钩子的名字，并可以查看原文。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

- **所有钩子点共用一套契约。** `tool_result` 脚本的安装、导入、停用、超时和沙盒与其他钩子脚本相同。
- **哪些结果会交给钩子。** 一轮里工具返回的每份结果，失败的也在内。被拒绝的调用没有结果可交，压缩过程中的调用和 subagent 的 Session 里的工具不咨询钩子。
- **可以改什么。** 只有文本。状态和图片不变，图片也不会交给脚本。
- **多个钩子**依次执行，每个拿到的都是前一个留下的文本，模型读到最后的文本。
- **没有可用的回答。** 空白回答、失败、超时，或增加的文本过多，都让文本保持不变，并继续执行下一个钩子。失败会记录下来。用户停止时不等钩子。
- **记录。** 先按工具返回的原样记录结果。每次改动随后记为一条 `hook` 记录，写明是哪次调用，并保存新文本。不改写已有记录，也不新增记录类型。
- **密钥。** 脱敏在钩子之前完成，脚本看到的不会比模型原本能看到的更多。钩子不是脱敏手段，因为原文仍在 Trace 里。

## Invariants
[invariants]: #invariants

### 保留原文

> 无论钩子怎么回答，Trace 都保留工具返回的原样结果。

否则没有人能分清是钩子错了还是工具错了。

### 回放只读取，不运行

> 恢复会话和压缩时，模型读过的文本取自 Trace，绝不为过去的结果再运行钩子。

再运行一次可能得到另一份文本：模型的历史会随之改变，供应商的提示词缓存也会失效。

### 钩子不能破坏结果

> 钩子失败、卡住或答非所问时，模型读到的就是没有这个钩子时会读到的文本。

## Drawbacks
[drawbacks]: #drawbacks

每次工具调用之后，模型都要等脚本跑完。粗心的脚本可能藏起模型需要的内容；脚本不写明去掉了什么，模型就无从得知。改动后的文本与原文各存一份。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

- **照搬另一工具的事件，另建一套钩子系统**（本文初稿：18 个事件、匹配器和授权）。其余事件没有人提出需要，而钩子今后的每项功能都得做两遍。导入时，Agent 可以转换其他工具的钩子。
- **在结果记录上加字段。** 每个读取记录的程序都要学会它。`hook` 记录本来就用来保存钩子的回答。
- **由各个工具自己缩短。** 工具无法知道某个项目的测试输出里哪些行没有用。

## Prior art
[prior-art]: #prior-art

Claude Code 和 Codex 的 command hook 通过 stdin 和 stdout 传递 JSON，也都有一个在工具调用之后补充反馈的点。现有钩子点采用同样的形式。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

没有。不在目标之内：改写调用参数、修改图片、运行仓库自带配置里的钩子。

## Future possibilities
[future-possibilities]: #future-possibilities

插件可以为常见的测试工具提供现成的钩子。

---

## Changes

### v1.0.0

- 初始版本：`tool_result` 钩子点、改动的记录与回放方式，以及它的不变量。
