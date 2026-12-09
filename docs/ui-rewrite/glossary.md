# Penguin Kit en↔zh glossary

This is the source of truth for people. The machine-readable copy is
`packages/kit-site/content/glossary.json`, and the tables below are generated from it by
`node packages/kit-site/scripts/gen-glossary.mjs`. To change a term, edit the JSON and regenerate;
`pnpm --filter @prismshadow/penguin-kit-site run test` fails when the two differ.

The term table is the one approved from the research (`research-content.md` §4), checked against
the terms the original PenguinHarness already uses. Where the original disagrees, the term is
marked **pending** and listed under [Needs the user](#needs-the-user). Until you rule on it, the
checker enforces the approved table's value, and the codemod leaves the term alone.

## Terms

Status:

- **approved**: from the approved table.
- **proposed**: a PenguinHarness concept the table does not cover. The zh is what the original
  product uses, unless the notes say otherwise.
- **pending**: the original disagrees; see the decision with the same ID.

“Forbidden zh” is checked where the English of the same key has the term. Entries marked
(anywhere) are also checked in Chinese text that has no English pair.

<!-- glossary:terms -->
| en | zh | Context | Forbidden zh | Notes | Status |
|---|---|---|---|---|---|
| session | **会话** | noun: the container with state (model, workspace, history) | 对话 / 聊天 for a session | A session holds a conversation. The original Web App also keeps the English “Session” in 33 of 108 strings; Chinese UI text uses 会话. | approved |
| conversation / chat | **对话** | noun: the message thread inside a session | 聊天 | Not 聊天 in a work tool. | approved |
| agent | **Agent** | noun; keep English, capital A, spaced from Chinese | 智能体 (anywhere); 代理 (collides with proxy); 助手 / 助理 | 代理 is only forbidden where the English says agent, because 代理 is also “proxy”. | pending (D1) |
| sub-agent | **子 Agent** | noun | 子智能体 (anywhere); 子代理 (anywhere) | Follows agent. | pending (D1) |
| workspace | **工作区** | noun | 工作空间 (anywhere) |  | approved |
| approve | **批准** | verb, button, resolved state (已批准) | 审批 on a button; 通过 / 同意 / 采纳 | A decision on a request or a plan. The button never says 审批. | approved |
| allow (scope) | **允许** | button with a scope: 允许本次 / 本会话内允许 / 始终允许 | — | Scope words: 本次 (this time), 本会话内 (this session), 始终 (always). Not 总是允许 / 永久允许. | approved |
| always allow | **始终允许** | button | 总是 / 永久 / 永远 / 一律允许 (anywhere) |  | approved |
| approval | **审批** | noun: the request or the process (审批请求, 待审批, 审批模式) | 授权请求 |  | approved |
| deny / reject | **拒绝** | verb, button, resolved state (已拒绝) | 驳回 / 否决 |  | approved |
| auto-approve | **自动批准** | verb, setting, resolved state | 自动审批 (anywhere); 自动通过 / 自动允许 (anywhere); 自动放行 |  | pending (D2) |
| tool call | **工具调用** | noun | — | “Tool use” as a capability is 工具使用. | approved |
| context window | **上下文窗口** | noun | 上下文长度 (only for a model's context length) |  | approved |
| token (LLM unit) | **Token** | noun; keep English, capital T. Counter: 1,200 个 Token | 令牌 (auth tokens only) | 令牌 is for auth and access tokens only. Design tokens: see design-token. | pending (D4) |
| design token | **令牌** | noun: a theme value (颜色令牌, 动效令牌) | — |  | pending (D5) |
| prompt | **提示词** | noun | bare 提示 (means hint) |  | approved |
| system prompt | **系统提示词** | noun | 系统提示 | 系统提示 alone is not forbidden everywhere: it also renders “system notice”. | approved |
| model | **模型** | noun | — |  | approved |
| run | **运行** | verb, and noun (一次运行, 运行记录) | 执行 for a run | Not required in pairs: “run” has too many senses (跑, 运行中, 正在…). | pending (D6) |
| plan mode | **计划模式** | noun | Plan 模式 / 规划模式 (anywhere) |  | approved |
| plan (billing) | **套餐** | noun | 计划 / 方案 for a billing plan |  | approved |
| checkpoint | **检查点** | noun. The action is 回退 (rewind); restore is 恢复 | 存档点 (anywhere); 快照 for a checkpoint |  | approved |
| rewind | **回退** | verb, button | — |  | approved |
| thinking (status) | **思考中…** | status; done states 已思考 / 思考了 {duration} | — |  | approved |
| reasoning effort | **推理强度** | setting name | 推理努力 / 推理工作量 / 推理等级 (anywhere); 思考等级 / 思考强度 / 思考级别 |  | pending (D3) |
| MCP server | **MCP 服务器** | noun | MCP 服务 (anywhere); MCP Server in zh text (anywhere) |  | pending (D7) |
| workbench | **工作台** | noun (PenguinHarness: a plugin-provided page inside a session) | — |  | proposed |
| machine | **机器** | noun (a host PenguinHarness runs on; 这台机器 / 这台 Mac) | 设备 for a machine |  | proposed |
| dock | **停靠栏** | noun (the kit's Dock: the tabbed side or bottom panel) | 程序坞 (the macOS Dock) | The macOS Dock keeps its name: “Dock”. The original app never names the dock; it says 右侧栏 / 下侧栏 / 面板. | proposed |
| harness | **Harness** | noun; keep English, capital H (Agent Harness) | 夹具 / 线束 / 挽具 (anywhere) |  | proposed |
| plugin | **插件** | noun | — |  | proposed |
| theme pack | **主题包** | noun | — |  | proposed |
| safe mode (rescue) | **安全模式** | noun. The rescue surface itself has no user-facing name: its title is 界面出错了 | — |  | proposed |
| skill | **技能** | noun | — | Docs prose keeps “Skill”; UI says 技能. | proposed |
| project | **Project** | noun (PenguinHarness's tenant unit); keep English | — | In generic kit demos (a code project) 项目 is fine. | proposed |
| task | **任务** | noun. Docs prose keeps “Task” for one agent turn | — |  | proposed |
| trace | **Trace** | noun; keep English. An imported .jsonl file is 轨迹文件 | 追踪 |  | proposed |
| provider | **供应商** | noun (a model provider) | 提供商 / 服务商 |  | proposed |
| server (PenguinHarness) | **服务端** | noun: the PenguinHarness server process. A machine that serves is 服务器 | — |  | proposed |
| memory | **记忆** | noun (agent memory; RAM is 内存) | — |  | proposed |
| allow-all / read-only / deny-all / always-ask | **全部放行 / 放行只读 / 全部拒绝 / 总是询问** | names of the four approval modes | — |  | pending (D2) |
<!-- /glossary:terms -->

## Typography

The rules come from sparanoid's 中文文案排版指北 and Ant Design (both MIT).
[AutoCorrect](https://github.com/huacnlee/autocorrect) (MIT) checks spacing and punctuation. It
ships on npm as WebAssembly (`@huacnlee/autocorrect`), so it runs offline on every platform.

<!-- glossary:typography -->
| Rule | Checked by |
|---|---|
| One half-width space between Chinese and Latin letters or digits: 「Agent 会话」「6 月 2 日」「共 {count} 页」. No space beside full-width punctuation. | AutoCorrect (@huacnlee/autocorrect) format() differs only in whitespace |
| Full-width punctuation in Chinese text (，。：；？！「」（）); half-width inside an English phrase or code; brackets around all-Latin content may be half-width. | AutoCorrect format() differs in other characters |
| The ellipsis is “…” (one character) in UI and “……” in running prose; never ASCII “...”. | ascii-ellipsis |
| 你, never 您. | you-formal |
| No 。 at the end of a button, title, label, tab, menu item or placeholder. | trailing-period, on keys named like title, label, placeholder, button, tab, action |
| 「」 for UI labels and quoted words in Chinese; “” only inside quoted English. | none yet |
| Full-width ： in UI (a deliberate deviation from Microsoft's half-width colon). | AutoCorrect |
<!-- /glossary:typography -->

Examples:

| ✅ | ❌ |
|---|---|
| 新建 Agent 会话 | 新建Agent会话 |
| 共 3 页 | 共3页 |
| 6 月 2 日 | 6月2日 |
| 另存为… | 另存为... |
| 保存 (button) | 保存。 |
| 你确定要删除吗？ | 您确定要删除吗？ |

## Where the checker looks

`packages/kit-site/scripts/check-glossary.mjs` is part of the kit site's `test` script. It reads:

| Source | Pairs by | Checks |
|---|---|---|
| `packages/kit/src/components/kit-provider.tsx` | the `en` and `zh` dictionaries, key by key | all |
| `packages/kit-site/src/blocks/*.tsx` | every object literal with `en` and `zh` properties | all |
| `packages/kit-site/src/examples/zh.json` | English key → Chinese value | all |
| `descriptionZh` in `src/content/**/*.mdx` | `description` beside it | all |
| `src/content/docs/*.zh.mdx` bodies | no pair | forbidden (anywhere), typography |

Kinds of violation:

- `missing-term`: the English has a term, and the Chinese has none of its accepted renderings.
- `pair-forbidden`: the English has a term, and the Chinese uses a forbidden rendering of it.
- `forbidden`: a variant forbidden anywhere appears in Chinese text.
- `spacing` and `punctuation`: AutoCorrect would change the text. When only whitespace changes,
  the violation is `spacing`.
- `ascii-ellipsis`, `you-formal` (您), and `trailing-period`: a 。 at the end of a key named like
  a title, label, placeholder or button.

The copy was written before the glossary, so the gate is a ratchet.
`packages/kit-site/content/glossary-baseline.json` holds the count of each kind, and the check
fails only when a count goes up. To see the violations, run `node scripts/check-glossary.mjs --list
[kind]`. When a count goes down, lower the baseline with `--update-baseline`.

`packages/kit-site/scripts/apply-glossary.mjs` is the codemod. It applies the mechanical fixes: a
forbidden variant that has a replacement, `...` → `…`, 您 → 你, and AutoCorrect's spacing and
punctuation. By default it is a dry run; `--write` applies the fixes. It skips pending terms unless
you pass `--pending`, and it never rewrites a missing term, because that needs a person.

## The original product

Step 1 surveyed every Chinese string in the original PenguinHarness:

- the Web App: `packages/web`, with 4 336 en↔zh pairs from `src/lib/strings.ts` and
  `strings-en.ts` matched by key;
- the desktop shell, the landing page and blog, the docs site, the shared UI, the component
  gallery, and the CLI;
- the live site, penguin.ooo. It is a single-page app that switches language on the client, so
  the survey read the zh copy in its deployed bundles: the landing bundle and the docs bundle. The
  docs bundle matches `packages/docs/content` count for count;
- the repo skills penguin-harness-dev, penguin-harness-frontend and penguin-harness-writing.

Two written conventions in the original bear on the table:

- **The Web App dictionary** (header of `packages/web/src/lib/strings.ts`): “zh names the SURFACE
  「智能体」 — the nav entry, the grouping option, the panel — and keeps "Agent" as-is inside
  running prose.” It also keeps Workspace, Token, Task, Session, Project and Trace capitalized.
- **The writing skill** (`.agents/skills/penguin-harness-writing/reference/zh-style.md`) applies to
  docs and posts, not to UI. In prose, it keeps Agent, Harness, Workspace, Token, Session, Project,
  Skill, Plugin, Trace and Workbench in English. It quotes UI labels in 「」 exactly as the product
  spells them (「工作台」「智能体」). It also requires the CJK–Latin and CJK–digit space and
  full-width punctuation, and it bans 夹具 / 线束 / 挽具 for Harness.

Counts are occurrences in Chinese lines. The Web App ratios come from the key-matched pairs, so they
compare the same English string's Chinese.

<!-- glossary:original -->
| en | Glossary | Original | What the original uses | Example |
|---|---|---|---|---|
| session | 会话 | Mostly agrees | Web App pairs: 会话 73, Session (English) 33, 对话 6 of 108. Docs prose keeps “Session” 780× vs 会话 500× (writing-skill rule). | `packages/web/src/lib/strings.ts:634 选择会话` |
| conversation / chat | 对话 | Mostly agrees | Web App pairs: 对话 128, 会话 38, 聊天 1 of 169. 聊天 136× overall, mostly landing blog copy. | `packages/web/src/lib/strings.ts:5123 换模型开新会话…延续本对话` |
| agent | Agent | **Disagrees** | Deliberate split, documented in the header of packages/web/src/lib/strings.ts: 「智能体」 names the surface (nav entry, list page, grouping option, panel), and “Agent” stays in running text. Web App pairs: Agent 220, 智能体 46 of 277. Overall: Agent ≈5 000, 智能体 338, 代理 229 (docs). | `packages/web/src/lib/strings.ts:103 nav.agents → 智能体` |
| sub-agent | 子 Agent | Mostly agrees | 子 Agent 346 (docs, landing), 子智能体 8 (Web App 4: the dock launcher and the child-session label). | `packages/web/src/lib/strings.ts:687 子智能体有待审批` |
| workspace | 工作区 | Agrees | Web App pairs: 工作区 36, Workspace (English) 7 of 45; 工作空间 0 anywhere. Docs prose keeps “Workspace” 184×. | `packages/web/src/lib/strings.ts:4549 仅工作区可写` |
| approve | 批准 | Agrees | Resolved state “Approved” → 已批准 (chat.decisionAllow, settings.moduleRequests). The tool-call button is English “Allow” → 允许, which is the allow row. Approval-mode names use 放行; see D2. | `packages/web/src/lib/strings.ts:4694 已批准` |
| allow (scope) | 允许 | Agrees | chat.approve “Allow” → 允许; 允许 197× overall. No scope buttons in the original; it uses 总是询问 for always-ask. | `packages/web/src/lib/strings.ts:4688 允许` |
| always allow | 始终允许 | — | Not in the original UI. |  |
| approval | 审批 | Agrees | Web App pairs: 审批 25 of 26 (one 授权请求 in errors.byCode.approval_not_found). | `packages/web/src/lib/strings.ts:4536 审批模式` |
| deny / reject | 拒绝 | Agrees | Web App pairs: 拒绝 14 of 15; 拒绝 770× overall, 驳回 1. | `packages/web/src/lib/strings.ts:4695 已拒绝` |
| auto-approve | 自动批准 | **Disagrees** | “Auto-approved” → 自动放行 (agent.permissionReadDescription, agent.mcpPermissionReadDescription); 自动批准 appears only in docs (5). | `packages/web/src/lib/strings.ts:2277 自动放行` |
| tool call | 工具调用 | Agrees | Web App pairs 7 of 8; 工具调用 260× overall. | `packages/web/src/lib/strings.ts:2284 为每次工具调用写一句说明` |
| context window | 上下文窗口 | Agrees | Web App pairs 3 of 3; 上下文窗口 88×, 上下文长度 1×. |  |
| token (LLM unit) | Token | Partly | Case is mixed: Token 564× vs token 410× (docs prefer lowercase). Web App pairs: Token 22, token 13, 令牌 1. | `packages/web/src/lib/strings.ts:4852 输入 tokens` |
| design token | 令牌 | — | The research table does not cover it. The component gallery, which the kit site replaces, uses 令牌 throughout (packages/ui-gallery/src/strings.ts, 14×), and so does the Web App's theme-pack page. The kit site today writes “主题 token”. | `packages/ui-gallery/src/strings.ts:1186 当前主题的图表令牌` |
| prompt | 提示词 | Agrees | 提示词 448×; bare 提示 for a prompt 0× in the Web App pairs. | `packages/web/src/lib/strings.ts:38 润色提示词` |
| system prompt | 系统提示词 | Agrees | Web App pairs 7 of 7; 系统提示词 106×, 系统提示 3× (landing, gallery). |  |
| model | 模型 | Agrees | Web App pairs 187 of 188. |  |
| run | 运行 | Mostly agrees | Web App pairs: 运行 55, 执行 16, 跑 3 of 94. 执行 is used for commands and actions: “Run plugin action” → 执行插件操作, “Enter to run” → Enter 执行. | `packages/web/src/lib/strings.ts:936 执行插件操作` |
| plan mode | 计划模式 | Agrees | 计划模式 9× (the plan plugin in docs/plugins and docs/skills); no Plan 模式 or 规划模式. | `packages/docs/content/plugins.zh.md:90 计划模式` |
| plan (billing) | 套餐 | — | No billing plans in the original. |  |
| checkpoint | 检查点 | Agrees | No checkpoint UI in the original. Docs use 检查点 for compaction checkpoints (6×). Version rollback is 回滚 (harnessHistory.rollback); withdrawing a queued message is 撤回. | `packages/docs/content/agent-loop.zh.md:426 压缩检查点` |
| rewind | 回退 | Agrees | 回退 72× (docs); “reverted” → 已回退 in chat.workspaceDirInvalid. | `packages/web/src/lib/strings.ts:4331 已回退` |
| thinking (status) | 思考中… | Agrees | “Thinking” → 思考 (chat.thinking, traces.kindThinking); the component gallery has 思考中 / 正在思考. | `packages/web/src/lib/strings.ts:4699 思考` |
| reasoning effort | 推理强度 | **Disagrees** | “Thinking level” → 思考等级 everywhere in the product: Web App pairs 10 of 10, 179× overall. 推理强度 10× (one blog post and docs); 思考强度 21× (landing). | `packages/web/src/lib/strings.ts:4273 思考等级` |
| MCP server | MCP 服务器 | Partly | Web App pairs: MCP 服务器 13 (plugins pages), MCP Server 8 (agent settings MCP tab). Docs: MCP Server 81, MCP 服务器 15. | `packages/web/src/lib/strings.ts:2289 添加 MCP Server` |
| workbench | 工作台 | Agrees | Web App pairs 58 of 61 (Workbench kept in English 5×). 工作台 723× overall. | `packages/web/src/lib/strings.ts:633 此会话工作台暂不可用` |
| machine | 机器 | Agrees | Web App pairs 110 of 120 (主机 1). |  |
| dock | 停靠栏 | Partly | The Web App does not name the dock: “Right sidebar” → 右侧栏, “Bottom panel” → 下侧栏, a dock tab → 面板. 停靠栏 12× (landing 6, ui-gallery 4). | `packages/web/src/lib/strings.ts:668 右侧栏` |
| harness | Harness | Agrees | Kept in English everywhere; the writing skill (zh-style.md) bans 夹具 / 线束 / 挽具. | `.agents/skills/penguin-harness-writing/reference/zh-style.md` |
| plugin | 插件 | Agrees | Web App pairs 118 of 121; 插件 2 070× overall. |  |
| theme pack | 主题包 | Agrees | Web App pairs 16 of 16. |  |
| safe mode (rescue) | 安全模式 | Agrees | rescue.* in the Web App: “Safe mode” → 安全模式; “rescue” is only an internal name. | `packages/web/src/lib/strings.ts:1184 已在安全模式` |
| skill | 技能 | Agrees | Web App pairs: 技能 57, Skill 8 of 68. |  |
| project | Project | — | Web App pairs: Project 78, 项目 24 of 103. | `packages/web/src/lib/strings.ts:2059 当前 Project 还没有智能体` |
| task | 任务 | Agrees | Web App pairs: 任务 41, Task 4 of 46. |  |
| trace | Trace | Agrees | Web App pairs: Trace 21, 轨迹 5 of 25. |  |
| provider | 供应商 | Partly | Web App pairs: 供应商 7, 服务商 3, 厂商 3, 提供商 1 of 18. 供应商 376× overall. |  |
| server (PenguinHarness) | 服务端 | — | Web App pairs for “server”: 服务端 133, 服务器 47 of 230. |  |
| memory | 记忆 | Agrees | Web App pairs: 记忆 42 of 48. |  |
| allow-all / read-only / deny-all / always-ask | 全部放行 / 放行只读 / 全部拒绝 / 总是询问 | — | 放行 is the original's word for an approval mode letting calls through: Web App, docs (chat, agents, concepts, agent-api) and four blog posts. | `packages/web/src/lib/strings.ts:4601 全部放行` |
<!-- /glossary:original -->

Other checks of the original:

- **你 / 您:** 您 appears 0 times in the original's Chinese and 你 appears 1 483 times. Agrees.
- **Ellipsis:** “…” appears 568 times. ASCII `...` appears 21 times, almost all in code or
  commands. Agrees.
- **Spacing:** the writing skill already requires the space, and the docs follow it. The Web App
  joins interpolated names straight onto Chinese (`在{0}上执行`) because the value may itself be
  Chinese. The checker does not flag a `{placeholder}`.

## Needs the user

These are the terms where the original product's established usage disagrees with the approved
table. Each lists the case for both sides and a recommendation. None of them is decided here.

<!-- glossary:pending -->
### D1. agent: Agent everywhere, or 「智能体」 for the surface?

- **Approved table:** Agent (keep English) everywhere; forbid 智能体 and 代理.
- **Original product:** A deliberate, documented split: 「智能体」 names the surface (the Agents nav entry and page, the grouping option, the panel), and “Agent” stays in running text (header of packages/web/src/lib/strings.ts; the writing skill copies 「智能体」 as a UI label). Web App pairs: Agent 220, 智能体 46 of 277. Docs and blog posts use Agent ≈2 900× and 智能体 135×. Sub-agent is 子 Agent 346× and 子智能体 8×.
- **Case for the original:** Users met 「智能体」 as the name of the page they open every day, and the split is written down in the code. A page or nav name in Chinese reads better than a bare English noun.
- **Case for the approved table:** The original does not keep its own split: 智能体 also appears inside running text (agent.authorInfo uses both words in one sentence; the AI-create prompts and kit-site copy say 让智能体… in prose). The kit's components are generic, so they have no nav surface to label. The research found the field split three ways (Agent, 智能体, 代理), and one word is the only rule a checker can enforce.
- **Recommendation:** Keep Agent as the one term in kit components, blocks and the kit site. Allow 「智能体」 only as the name of PenguinHarness's own Agents page and nav entry, when the app is rebuilt on the kit; enforce that with a per-key allowlist, not a general exception. If you would rather keep the original's split as it is, flip agent to accept 智能体 for keys ending in nav/title/page.

### D2. approval modes and auto-approve: 放行 or 批准?

- **Approved table:** approve 批准, allow 允许 (本次 / 本会话内 / 始终), auto-approve 自动批准.
- **Original product:** The tool-call button is “Allow” → 允许 and the resolved state is 已批准, which match the table. But the four approval modes are 全部放行 / 放行只读 / 全部拒绝 / 总是询问, and “auto-approved” is 自动放行. That wording is used the same way in the Web App, the docs (chat, agents, concepts, agent-api, configuration) and four blog posts.
- **Case for the original:** The wording is consistent and has been in the docs and posts for a long time, and 放行 is precise: it lets a call through without anyone deciding. 自动批准 implies a decision, which nobody makes.
- **Case for the approved table:** One verb family (批准 / 允许 / 拒绝) is easier to learn than four (批准, 允许, 放行, 拒绝). The research found 自动批准 in Lobe, VS Code and Roo, and no product outside PenguinHarness uses 放行.
- **Recommendation:** Keep the original: 放行 for approval-mode names and 自动放行 for auto-approve, because it is consistent, established and more precise. Keep 批准 for the decision (已批准) and 允许 for scope buttons. Also adopt 始终 over 总是 for the scope button only (始终允许), and keep the mode name 总是询问 as it is.

### D3. reasoning effort: 推理强度 or 思考等级?

- **Approved table:** 推理强度.
- **Original product:** 思考等级, used the same way throughout the product: the Web App's composer, Project defaults, company mode and API settings (10 of 10 pairs, 179× overall). The English is “Thinking level”. 推理强度 appears 10×, in one blog post and in docs.
- **Case for the original:** The term is consistent, appears on a control users touch in every conversation, and pairs with the English the app already ships.
- **Case for the approved table:** Lobe, Roo, Kimi and Qoder say 推理强度, and “effort” is what provider APIs call it (reasoning_effort). 等级 suggests discrete grades, but the setting is a dial.
- **Recommendation:** Keep 思考等级, paired with “Thinking level” in English. The original is consistent, and the kit's one 推理强度 (the model selector demo) should follow the product.

### D4. Token: case, and 令牌

- **Approved table:** Token, capital T; 令牌 only for auth tokens.
- **Original product:** Mixed: Token 564× and token 410× (the docs mostly lowercase). The Web App writes 输入 tokens / 压缩阈值（token） next to 总 Token. 令牌 is used for auth tokens (desktop one-time token, CLI session token), which agrees with the table.
- **Case for the original:** Lowercase token reads as a common noun, as Claude Code's docs write it.
- **Case for the approved table:** The original is inconsistent even inside one screen, so either choice changes something. Capital T matches Agent and the Web App's dictionary comment (“keep domain terms capitalized… Token”).
- **Recommendation:** Token, capital T, as approved. The original contradicts itself, so the approved table wins.

### D5. design token: 令牌 or “token”?

- **Approved table:** Not covered. The table reserves 令牌 for auth tokens.
- **Original product:** The component gallery that the kit site replaces says 令牌 for design tokens throughout (14×: 图表令牌, 进出令牌, 布局令牌), and so does the Web App's theme-pack page (主题包没有写的令牌与配方). The kit site today writes 主题 token.
- **Case for the original:** The gallery is the kit site's direct predecessor and is consistent. The table's rule was written to keep LLM tokens away from 令牌, and a design token is not an LLM token.
- **Case for the approved table:** With two meanings for 令牌 (auth and design), and Token for the LLM unit, a reader sees three words for one English word.
- **Recommendation:** 令牌 for design tokens (颜色令牌, 动效令牌), as the gallery does, and Token for the LLM unit. Context always tells auth tokens and design tokens apart.

### D6. run: 运行 only, or 执行 for commands?

- **Approved table:** 运行; avoid 执行.
- **Original product:** 运行 55, 执行 16 of 94 Web App pairs. 执行 is kept for commands and actions: 执行插件操作, Enter 执行, 执行命令.
- **Case for the original:** 执行命令 is idiomatic Chinese, and the original is consistent about the split.
- **Case for the approved table:** One word is simpler to check. The table's own note says avoid 执行 for the noun “a run”.
- **Recommendation:** 运行 for agents, tools, tests and the noun (一次运行); allow 执行 for commands and actions. The checker forbids 执行 only where the English says run and no command or action is in sight.

### D7. MCP server: MCP 服务器 or MCP Server?

- **Approved table:** MCP 服务器.
- **Original product:** Split by screen: the Web App's plugin pages say MCP 服务器 (13), and the agent settings MCP tab keeps MCP Server (8). The docs use MCP Server 81× and MCP 服务器 15×.
- **Case for the original:** MCP Server is the spec's own name, and the docs lean that way.
- **Case for the approved table:** The original contradicts itself between two screens of the same app. MCP 服务器 is what Claude Code, Cursor, VS Code, Lobe and Dify use.
- **Recommendation:** MCP 服务器, as approved. The original contradicts itself.

### D8. session and workspace: 会话 / 工作区, or the English kept in Chinese text?

- **Approved table:** 会话 and 工作区; forbid 工作空间.
- **Original product:** The Web App's UI mostly agrees: for “session” 会话 73, English “Session” 33 and 对话 6 of 108; for “workspace” 工作区 36 and Workspace 7 of 45. Docs and blog prose follow the writing skill, which keeps the English: Session 780× vs 会话 500×, Workspace 184× vs 工作区 41×. The Web App also renders “conversation” as 会话 in 38 of 169 strings.
- **Case for the original:** Readers of penguin.ooo's docs met Session and Workspace as named concepts, and the English matches the API and CLI (session_id, --workspace).
- **Case for the approved table:** In the UI the original already uses 会话 and 工作区 most of the time; the English forms there are drift. A Chinese reader scans a Chinese label faster, and every comparable product uses 会话 / 工作区.
- **Recommendation:** Kit components, blocks and the kit site's zh pages use 会话 and 工作区, as approved. The penguin.ooo docs keep their own prose rule; this checker does not read them. Clean up the Web App's English “Session” and its conversation→会话 drift when it moves onto the kit.
<!-- /glossary:pending -->
