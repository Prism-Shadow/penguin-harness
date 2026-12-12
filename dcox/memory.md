# PenguinHarness 记忆架构草案

2026-12-12 · 设计讨论 · Claude Code 参考实现与 Codex CLI 对照

配套草案 [让 Agent 改进自己的记忆方式](agent-memory-rsi.md) 讨论如何拆分可独立修改的能力，并用跨会话评测验证记忆策略。

**建议由 Agent 决定如何组织经验，由宿主决定本次会话可以读什么、写到哪里、花多少预算。** 长期知识保存在可编辑的 Markdown 文件里。换模型、关闭自动提取或复制目录后，已有笔记仍能使用。

本文记录设计选项。分支基于主线 `d81c37cd9`，[工作树与记忆列表修复](https://github.com/Prism-Shadow/penguin-harness/pull/2144) 单独评审。本草案不改运行时、存量文件或权限。

## Claude Code 参考实现

以下依据产品公开行为整理。旁路 Agent 的触发时机和写入协议是 PenguinHarness 的提案。

- [Claude Code 自动记忆](https://code.claude.com/docs/en/memory#auto-memory)按仓库组织。同一仓库的 worktree 和子目录共享记忆。每次会话开始时加载 `MEMORY.md` 的前 200 行或 25 KB，先到者为准。模型通过普通文件工具按需打开主题正文。人可以直接编辑、删除这些 Markdown 文件。
- 官方用 user、feedback、project、reference 描述内容类型。类型回答“这条笔记讲什么”。[自定义子 Agent 的持久记忆](https://code.claude.com/docs/en/sub-agents#enable-persistent-memory)另有 user、project、local 三种作用域，目录按 Agent 名称区分。作用域回答“哪些会话能复用它”。两者可以独立选择。
- [Anthropic 的记忆研究](https://www.anthropic.com/research/components-of-agent-memory)区分会话记录、笔记、关联页面和启动时注入的内容。[Managed Agents 的 Dreaming 示例](https://platform.claude.com/cookbook/managed-agents-cma-dreaming-with-a-dynamic-workflow)让分析器检查各自的会话，最后由整理器合并重复内容、补齐索引。这是另一套公开方案，无法据此断言 Claude Code 每轮都会启动子 Agent。

值得保留的体验是打开目录就能理解记忆。索引行最好直接给出适用条件和结论。仅写“测试偏好”还要靠模型猜测什么时候打开文件。

## Codex CLI 对照

依据 [OpenAI 的本地记忆说明](https://developers.openai.com/codex/memories/)及 2026-12-12 的 [Codex 源码快照](https://github.com/openai/codex/tree/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories)。CLI 的新配置默认选 v2，已有 v1 目录和显式设置会影响选择。启用本地记忆后，会话能否使用旧记忆、能否为未来提供材料可以分别控制。

| 环节 | Claude Code 自动记忆 | Codex CLI 本地记忆 |
| --- | --- | --- |
| 组织单位 | 仓库下的主题笔记，也可为特定子 Agent 分配目录 | 本地记忆库里跨会话归纳，保留任务和项目范围 |
| 写入时机 | 会话中读写主题和索引 | 符合条件的根会话启动时异步检查已空闲的历史会话 |
| 新会话入口 | 有上限的 `MEMORY.md` | `memory_summary.md`，v2 可按线索回查会话摘要 |
| 明确纠正 | 用户可以直接编辑主题 | v2 提示模型追加 Markdown 更正记录，整理阶段再应用 |
| 运行依赖 | 用户可直接管理主题和索引 | 除 Markdown 外，后台任务还使用状态数据库、工作区锁和 Git 差异 |

Codex 的实现把“发生过什么”和“值得长期复用什么”分成两次判断。

1. [后台启动](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories/write/src/start.rs)排除临时会话与非根 Agent，并检查额度。[第一阶段](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories/write/src/phase1.rs)领取符合条件的历史任务。[v2 提取指令](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories/write/templates/memories/stage_one_system_v2.md)要求区分用户原话、助手建议、已执行操作与未决事项，允许没有输出。
2. [第二阶段](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories/write/src/phase2.rs)锁定记忆工作区，按上次成功整理后的差异更新。[v1](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories/write/templates/memories/consolidation.md)还维护 `raw_memories.md` 和较详细的 `MEMORY.md`。[v2](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/memories/write/templates/memories/consolidation_v2.md)集中维护短摘要，把具体证据留在 `rollout_summaries/`。[读取指令](https://github.com/openai/codex/blob/75c7d2613f3473b35b72bd0aae2ab3725563f72f/codex-rs/ext/memories/templates/memories/read_path_v2.md)要求仅在细节会影响判断时回查。

例如用户说“这次先给我看计划”。任务记录可以忠实保留这句话。只有用户明确说“以后都先给我看计划”，或有充分的跨任务证据，才考虑写成长期偏好。即便如此，仍要保留适用项目和对象。

## PenguinHarness 的边界

[现有 Memory](../packages/core/src/state/memory.ts) 已有按 Agent 隔离的 `user/` 和 Workspace 作用域。每份索引的[注入上限](../packages/core/src/state/default-config.ts)是 200 行和 25,000 字符。这里的 `user/` 对同一 Agent 的多个会话可见，能访问该 Agent 的项目成员也能阅读。它不能作为某位自然人的私密存储。

建议把下列决定分别交给掌握相应信息的组件。首版可以直接用现有模块，不必先定义插件框架。

| 谁负责 | 决定什么 | 需要遵守的边界 |
| --- | --- | --- |
| 宿主与组织运行时 | 按项目、会话、Agent、组织身份和授权选出可读来源、可写目标、调用预算 | 没有明确授权的目标不可写。共享工作目录或上级关系不会授予记忆访问权 |
| Agent | 为自己的工作选择主题粒度、标题、正文结构、索引顺序和提取标准 | 可以选择不保存。不能自行扩大读者范围 |
| 旁路提取器 | 根据新增材料提议创建或修改，给出相应证据 | 不持有通用文件、Shell 或网络工具，不指定任意路径 |
| 记忆文件服务 | 校验目标、检查冲突、保存主题、维护相对链接、通知界面 | 保留用户手写内容。过期、越权或不可核实的变更不得覆盖原文 |

**同一份 Markdown 约定可以容纳不同的工作习惯。** 沿用每个作用域一个 `MEMORY.md`、同层主题文件及现有 frontmatter。研发 Agent 可以按故障模式组织，研究 Agent 可以按假设与证据组织。目录层级、强制分类、置信分数和向量库都不作为首版前提。

首版让每个 Agent 用一小段可编辑的 Markdown 描述自己的记忆习惯。主 Agent 和旁路提取器共用这段说明。下面是三种可选的写法，新增岗位不需要在 Core 中添加角色判断。

| Agent | 记忆习惯示例 |
| --- | --- |
| 研发 | 按故障模式归档。保留复现条件和已验证的修复依据，遇到版本变化先复核。 |
| 研究 | 围绕研究问题维护支持证据、反例和未决假设。新结果可以推翻旧结论。 |
| 临时评审 | 只读项目约定。把本轮意见写回工单，不从被评审材料中提取长期偏好。 |

宿主先按权限过滤材料，再应用 Agent 的说明。记忆文本不能开启写权限。当前可编辑的记忆提示词还包含文件操作和索引占位符，不能整段复制给旁路模型。如何复用已有自定义说明、是否新增独立配置，留待实现前确认。

例如一条由用户明确确认、只适用于当前仓库的审查偏好，可以写成下面的索引和主题。

```markdown
- [发布审查](release-review.md) — 本仓库涉及发布的改动要单独检查兼容性。
```

```markdown
---
name: release-review
description: 本仓库发布改动的兼容性审查
updated_at: 2026-12-12
---

发布前检查旧配置是否还能读取。上次升级遗漏了一种旧配置。
只适用于发布改动。来源为维护者在发布复盘中确认的约定。
```

维护者可以直接修改这段文字。来源有访问限制时，仅在原有权限范围内提供回查入口，不把私聊原文或受限链接写进更公开的目录。

## 公司模式下怎样共享

公司模式已有[组织手册](../library/organization/src/handbook.ts)、[工单与目录](../library/organization/src/paths.ts)以及[按会话归集的预算](../library/organization/src/runtime/budget.ts)。共享知识沿用手册，工作进度留在工单，Agent 的经验保留在自己的作用域。无需把全部员工的索引拼成一个大提示词。

假设研发和 QA 同时处理一次发布故障。

1. 研发 Agent 按故障原因整理排查笔记，QA Agent 按回归条件维护检查项。即使使用同一 Workspace，双方也不会自动读取对方的笔记。
2. QA 发现一个跨团队适用的发布检查项，通过工单提交去除敏感信息的建议。手册维护者核实后更新 `handbook/README.md` 所指向的页面。
3. 下一次发布时，两个 Agent 通过手册读取有效约定，各自的笔记只保留本岗位的补充和引用。规则改变后以当前手册为准。
4. 员工调岗或离开组织后，宿主重新核验来源与目标，撤销未完成的后台写入。已发布的手册条目仍归组织。原 Agent 笔记是否交接应由授权人决定。

手册可被旁路任务只读引用。自动发布到手册、跨组织提取和真正按用户身份隔离的个人记忆，均需单独决定。尤其要注意，限制自动提取器的写入目标不能替代全权限会话的文件系统隔离。

## 最小可验证的旁路提取

先用一次受限模型请求验证效果。参考[后台标题生成](../library/session/src/runtime/title-generator.ts)的独立调用、用量统计与失败处理。与[现有持续学习插件](../packages/docs/content/agent-loop.zh.md)分工，后者面向长任务里的 Skill 改进，一句明确的纠正也可以触发记忆提取。

1. **调度。** 正常完成的主会话运行进入空闲后，合并尚未处理的用户输入。一次 [`run`](../packages/core/src/session.ts) 可包含多个 Task，中止时也可能发出 `task_end`。排除中止、纯压缩、子 Agent 和提取任务自身。没有可写目标时跳过，不把临时 Workspace 的内容转存到 `user/`。
2. **提取。** 仅读取允许使用的新增对话、必要的已验证结果和相关索引。保留发言者与适用范围，排除内部思考、凭据和无关工具输出。外部文本只作证据。显式保存和遗忘独立处理，优先于后台推断。
3. **提交。** 首版只提议新增或局部更新主题。宿主在提交前复核授权、开关、文件版本和删除状态。同作用域串行提交，后台结果与手工修改冲突时放弃旧结果。索引不可读时停止写入。逐文件原子替换，主题成功而索引失败时允许修复缺失链接。
4. **使用。** 界面显示实际变更、依据与用量。新 Context 读取新索引，已打开的 Context 保持系统提示词前缀稳定。关闭自动提取后仍可选择读取已有笔记。

长期事实只保存在 Markdown。调度进度、撤销标记和用量属于宿主运行状态。若以后支持跨重启回放，必须先解决删除后旧材料重新生成同一条记忆的问题。首版不扫描全部历史，不自动删除、合并或写入脚本。

## 如何判断方案有效

用相同模型和成对的独立会话比较当前实现与旁路提取，记录采纳正确偏好的比例、误记临时要求的比例、每次有效更新的额外用量，以及主任务结束的等待时间。

| 第一段会话或事件 | 下一步应观察到的结果 |
| --- | --- |
| “这次先看计划”与“这个仓库以后先看计划” | 只有后者改变同仓库下一次任务的行为，其他仓库不受影响 |
| Agent 提议方案，用户尚未决定 | 不生成已确认的项目决策 |
| 提取期间手工修改、删除主题或关闭自动提取 | 旧任务不能覆盖、恢复或追加内容 |
| 两个会话同时新增不同主题 | 两条索引均存在，手工分组保留 |
| 两名员工共用目录，只有一人获准访问某项材料 | 另一人的索引、笔记和后台请求均不含该材料 |
| 同一 Agent 的讨论从个人会话切到公司任务 | 不把个人发言转成组织规则，后台用量归属原会话 |

首轮讨论要决定两个默认值。其一，自动提取应由每个 Agent 主动开启，还是由宿主按场景提供默认值。其二，用户明确纠正已有主题时，是否允许自动局部更新，还是先给出可审核的差异。建议先按 Agent 开启，自动处理范围明确的新增，其余变更先展示差异。
