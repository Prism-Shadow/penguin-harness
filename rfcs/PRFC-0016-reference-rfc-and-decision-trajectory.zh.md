# PRFC-0016 Reference、RFC 与决策轨迹

[English](PRFC-0016-reference-rfc-and-decision-trajectory.md)

- Feature Name: `reference-rfc-and-decision-trajectory`
- Start Date: 2026-12-19
- Category: Meta

## Summary
[summary]: #summary

调用者读 **Reference**，决定下一步怎么做。维护者读 **RFC**，了解哪些性质在换掉实现后仍要保留，以及原因。评审者沿着 PR 里的**决策轨迹**，看是什么改变了作者的判断。**规范（Specification）**回答另一个问题：哪些结果必须出现、哪些不允许、哪些未作限定。答案写在定义规则的地方，不必另建第四份文档。

## Motivation
[motivation]: #motivation

宿主记下一个 Session，把机器人绑定到它的 ID。Session 还没跑过，宿主就重启了。绑定还在，却没有可供恢复的执行记录（Trace）。

这时，「创建 Session」和「恢复 Session」听起来都对。创建时分配新 ID，机器人仍然指向旧 ID；要恢复，又没有 Trace。调用者缺的恰好是这一点：**Session 可以先有身份，后有历史。**

## Guide-level explanation
[guide-level-explanation]: #guide-level-explanation

宿主要选对调用，Reference 里有这样一段就够了：

> 新建 Session 时，调用 `createSession`，省略 `sessionId`。如果宿主要重建一个已记录、从未运行且没有 Trace 的 Session，调用 `createSession` 时传入原来的 `sessionId`，已有绑定才能继续找到它。如果这个 Agent 下该 ID 已有 Trace，用该 ID 创建会失败，应改用 `resumeSession`。

人和 Agent 都需要这个区别，都不需要读废弃的补丁。这个例子说明怎样写契约，并不定义 Session API。

**被否决的方案写在哪？** 以「重新分配一个 ID 就好」为例：

- Reference 写影响调用的后果：要保住绑定，就得沿用原 ID。
- 如果多个实现必须在这一点上达成一致，RFC 解释为什么绑定指向逻辑上的 Session，而非某个运行时对象。
- PR 可以留下暴露问题的那个反例：任务在新 ID 下跑完了，机器人却还在监听旧 ID，回复始终没有送达。

这是三个问题，不是每次都要改三处。

## Reference-level explanation
[reference-level-explanation]: #reference-level-explanation

### 细到什么程度？

如果两种合理的理解会导致不同的调用、资源清理或失败恢复，就补上能让调用者选对的最小区别。如果两种结果都允许，且区别会影响调用，就写清不能假定什么。例如，接口接受指定的 ID，本身并不保证可以安全地重试创建。

答案写在公开声明上，随对应行为的改动一并更新。第一句单独读也要有用。归谁管理、何时生效、失败后会怎样，哪一项会改变答案就写哪一项。类型已经说清的，不再用文字复述。

### 规范由谁定义？

在给定范围和版本内，一条规则只在一处定义。

- 规则只涉及一个 API 时，该版本的 Reference 就是它的行为规范。
- 多个 API 共同遵守的规则，在负责这项设计的 RFC 里定义一次。
- 当独立开发的实现需要互通，而互通细节又有自己的演进节奏时，可以给协议单独写一份规范。例如，RFC 可以要求重连不得导致命令重复执行，通信协议规范则定义双方如何识别一次重试。

引用共享规范时，指明适用的版本和条款。受影响的 Reference 条目说明这对调用者意味着什么，不重复抄写规范。调用者不必先读懂报文格式，才能知道该不该重发命令。

设计提案不代表功能已经可用。测试通过只表明观察到了某个结果，不能把它变成承诺。如果某个版本违背了承诺，向受影响的调用者标明偏差，有安全的规避办法就一起说明。修复实现，或明确修订契约。不要悄悄把缺陷写成规则。

### 留下多少历史？

如果后来的人很可能再次选中某个被否决的方案，就在 PR 里留下反例和当时的决定。知道在什么条件下值得重议，也一并写明。已有讨论里的几句话就可能足够。不要公开 Agent 的原始对话或私有输入。

采用 squash 合并时，在最终提交里保留 PR 号。对 Reference 的源声明执行 `git blame`，找到对应提交，再进 PR 查看各个小提交和讨论。这些小提交不必成为 squash 提交的祖先。后续改写可能让这条线索中断，不能要求调用者靠还原历史才能用对接口。

不改变契约和设计的重构，无须新增文字。共享设计的变更和实现分开提，已有 RFC 覆盖这个问题就修订原文。

## Invariants
[invariants]: #invariants

### 调用者不读决策历史也能行动

> 即使决策轨迹消失，调用者仍必须能依据 Reference 及其引用的规范，选出受支持的做法。

PR 可以解释当初如何发现故障。如果只有 PR 说了故障后该如何恢复，契约就不完整。

## Drawbacks
[drawbacks]: #drawbacks

后来的维护者可能得重新摸索一次局部取舍。如果摸索的代价是破坏另一个实现，就应该把共同遵守的约束写进设计。

## Rationale and alternatives
[rationale-and-alternatives]: #rationale-and-alternatives

给每个 API 另写一份规范，会与 Reference 重复。把被否决的方案编成目录，容易让人误把旧建议当成现行规则。如果与旧方案的对比能解释一条长期约束，就把这段对比留在 RFC 里。例如，若某种失败不能安全重试，Reference 就写「遇到这种失败，不要重试」，而非「我们曾经讨论过重试」。

## Prior art
[prior-art]: #prior-art

[PRFC-0022](./PRFC-0022-rfc-invariant.zh.md#guide-level-explanation) 为必须长期成立的性质命名，供后来的设计引用。

## Unresolved questions
[unresolved-questions]: #unresolved-questions

一份 Reference 同时覆盖多个受支持的版本时，如何标明某项保证在不同版本间有差异？

## Future possibilities
[future-possibilities]: #future-possibilities

生成的条目可以链接到对应版本的源声明，让读者自行追溯历史，不必再维护一份索引。

---

## Changes

### v1.0.0

- 说明调用契约、共享规则和单次改动的取舍理由分别写在哪里。
