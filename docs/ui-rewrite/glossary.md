# Penguin Kit en↔zh glossary

This is the source of truth for people. The machine-readable copy is
`packages/kit-site/content/glossary.json`, and the tables below are generated from it by
`node packages/kit-site/scripts/gen-glossary.mjs`. To change a term, edit the JSON and regenerate;
`pnpm --filter @prismshadow/penguin-kit-site run test` fails when the two differ.

The term table started as the one approved from the research (`research-content.md` §4), checked
against the terms the original PenguinHarness already uses. Where the original disagreed, the user
ruled; the rulings are under [Decisions](#decisions). A new disagreement is marked **pending** and
listed under [Needs the user](#needs-the-user). Until it is ruled on, the checker enforces the
table's value, and the codemod leaves the term alone.

The user's rule for the rulings: **when no Chinese term is settled — products disagree, the original
PenguinHarness is split, or the Chinese is ambiguous — keep the English term, in its usual
capitalisation, spaced from Chinese.**

## Terms

Status:

- **approved**: in force. When a decision settled the term, its ID follows (D1–D8, or P1 for
  PenguinHarness's own terms); see [Decisions](#decisions).
- **proposed**: a PenguinHarness concept nobody has ruled on yet.
- **pending**: the original disagrees and the user has not ruled; see [Needs the user](#needs-the-user).

“Forbidden zh” is checked where the English of the same key has the term. Entries marked
(anywhere) are also checked in Chinese text that has no English pair.

<!-- glossary:terms -->
| en | zh | Context | Forbidden zh | Notes | Status |
|---|---|---|---|---|---|
| session | **会话** | noun: the technical container with state (model, workspace, history): its id, its API and log wording, a per-session scope. The chat people open and read is a conversation (对话) | 对话 / 聊天 for a session | A session holds a conversation. 会话 is for the technical session; what people see as a chat (sidebar, shortcuts, search, titles) is a conversation, 对话: 「搜索对话」, not 「搜索会话」 (d1 review, D7). Where the English says “session”, the Chinese is 会话, never 对话; English “Session” left in Chinese copy is drift. The penguin.ooo docs prose keeps its own rule (Session in English). | approved (D8) |
| conversation / chat | **对话** | noun: a chat with an Agent as people see it (sidebar, shortcuts, search, titles); the message thread inside a session | 聊天 | Not 聊天 in a work tool, and not 会话: that is the technical session (its id, API, logs). | approved |
| agent | **Agent** | noun, including navigation and page titles; keep English, capital A, spaced from Chinese | 智能体 (anywhere); 代理 for an agent (代理 is also “proxy”); 助手 / 助理 | One word everywhere, nav and page titles included. 代理 is only forbidden where the English says agent, because 代理 is also “proxy”. PenguinHarness's own nav label 智能体 changes to Agent in P4. | approved (D1) |
| sub-agent | **子 Agent** | noun | 子智能体 (anywhere); 子代理 (anywhere) | Follows agent. | approved (D1) |
| workspace | **工作区** | noun | 工作空间 (anywhere) | Kit and app UI say 工作区. The penguin.ooo docs prose keeps its own rule (Workspace in English). | approved (D8) |
| approve | **批准** | verb, button, resolved state (已批准) | 审批 on a button; 通过 / 同意 / 采纳 | The decision on a request or a plan: the 批准 button, 已批准. The button never says 审批. A call let through without a decision is 放行 (see auto-approve). | approved (D2) |
| allow (scope) | **允许** | button with a scope: 仅本次允许 / 本会话内允许 / 始终允许 | 放行 for a person's allow (放行 is only for calls let through without a decision) | Scope words: 仅本次 (this time), 本会话内 (this session), 始终 (always). Not 总是允许 / 永久允许. The resolved state of an allow is 已允许 (已在本会话内允许); 已批准 is the resolved state of 批准. Resolved, once: 已允许（仅本次） (en: Allowed only this time). The confirm button: when the card lets the person choose the scope (a radio list), it is a bare 允许 / Allow, since the choice above names the scope; when the card offers no scope, the button names it: 仅本次允许 / Allow once. | approved (D2) |
| always allow | **始终允许** | button | 总是 / 永久 / 永远 / 一律允许 (anywhere) |  | approved (D2) |
| approval | **审批** | noun: the request or the process (审批请求, 待审批, 审批模式) | 授权请求 |  | approved |
| deny / reject | **拒绝** | verb, button, resolved state (已拒绝) | 驳回 / 否决 |  | approved |
| auto-approve | **自动放行** | verb, setting, resolved state (auto-approved → 自动放行) | 自动批准 / 自动审批 / 自动通过 / 自动允许 (anywhere) | 放行 lets a call through without anyone deciding; 批准 is a decision. | approved (D2) |
| tool call | **工具调用** | noun | — | “Tool use” as a capability is 工具使用. | approved |
| context window | **上下文窗口** | noun | 上下文长度 (only for a model's context length) |  | approved |
| token (LLM unit) | **Token** | noun; keep English, capital T. Counter: 1,200 个 Token | 令牌 (auth tokens only) | 令牌 is for auth and access tokens only (see auth-token). Design tokens: see design-token. | approved (D4) |
| design token | **设计 Token / 主题 Token** | noun: a theme value (颜色 Token, 动效 Token); keep English, capital T | 令牌 for a design token (auth tokens only) | The Chinese is ambiguous: 令牌 is also an auth token. The checker tells the senses apart by the English: design / theme token vs access / API token. | approved (D5) |
| access token / API token | **令牌** | noun: a credential (访问令牌, API 令牌) | — | The only sense of 令牌. | approved (D5) |
| prompt | **提示词** | noun | bare 提示 (means hint) |  | approved |
| system prompt | **系统提示词** | noun | 系统提示 | 系统提示 alone is not forbidden everywhere: it also renders “system notice”. | approved |
| model | **模型** | noun | — |  | approved |
| run | **运行** | verb, and noun (一次运行, 运行记录) | 执行 for a run (allowed when the English says execute, or the object is a command or action) | 执行 is allowed when the English says execute or the object is a command or action (执行命令, 执行插件操作). Not required in pairs: “run” has too many senses (跑, 运行中, 正在…). | approved (D6) |
| plan mode | **计划模式** | noun | Plan 模式 / 规划模式 (anywhere) |  | approved |
| plan (billing) | **套餐** | noun | 计划 / 方案 for a billing plan |  | approved |
| checkpoint | **检查点** | noun. The action is 回退 (rewind); restore is 恢复 | 存档点 (anywhere); 快照 for a checkpoint |  | approved |
| rewind | **回退** | verb, button | — |  | approved |
| thinking (status) | **思考中…** | status; done states 已思考 / 思考了 {duration} | — |  | approved |
| reasoning effort / thinking level | **思考等级** | setting name; the English label is “Thinking level” | 推理强度 / 推理努力 / 推理工作量 / 推理等级 (anywhere); 思考强度 / 思考级别 (anywhere) |  | approved (D3) |
| MCP server | **MCP Server** | noun; keep English, capital S | MCP 服务器 (anywhere); MCP 服务 (anywhere) | The original is split between MCP 服务器 and MCP Server, so the English stays. | approved (D7) |
| workbench | **工作台** | noun (PenguinHarness: a plugin-provided page inside a session) | — |  | approved (P1) |
| machine | **机器** | noun (a host PenguinHarness runs on); 本机 / This machine for the local machine (DC) | 设备 for a machine |  | approved (P1) |
| dock | **Dock** | noun (the kit's Dock: the tabbed side or bottom panel); keep English, capital D | 停靠栏 (anywhere); 程序坞 (the macOS Dock) | No settled Chinese: the original never names the dock (右侧栏 / 下侧栏 / 面板) and 停靠栏 is rare. | approved (P1) |
| tooltip | **工具提示** | noun (the hover or focus label on a control) | 悬浮提示 / 悬停提示 | Bare 提示 is a hint (see prompt), so say 工具提示 in full. | approved |
| toast | **Toast** | noun: the transient notice (toast(), Toast); keep English, capital T | — | No Chinese term is settled (吐司 / 轻提示 / 消息提示 all appear in other systems), so the English stays, spaced from Chinese. | proposed |
| harness | **Harness** | noun; keep English, capital H (Agent Harness) | 夹具 / 线束 / 挽具 (anywhere) |  | approved (P1) |
| plugin | **插件** | noun | — |  | approved (P1) |
| theme pack | **主题包** | noun | — |  | approved (P1) |
| safe mode (rescue) | **安全模式** | noun. The rescue surface itself has no user-facing name: its title is 界面出错了 | — | Rescue mode is 安全模式; “rescue” is only an internal name. | approved (P1) |
| skill | **技能** | noun | — | Docs prose keeps “Skill”; UI says 技能. | approved (P1) |
| project | **Project** | noun (PenguinHarness's tenant unit); keep English | — | PenguinHarness's Project stays English. In generic kit demos (a code project) 项目 is fine; that includes the project scope of a permission rule in kit docs and patterns (在本项目中始终允许, 所有项目), which is the code project the agent works in. | approved (P1) |
| task | **任务** | noun. Docs prose keeps “Task” for one agent turn | — |  | approved (P1) |
| trace | **Trace** | noun; keep English. An imported .jsonl file is a Trace 文件 | 轨迹 (anywhere); 追踪 |  | approved (P1) |
| provider | **Provider** | noun (a model provider); keep English | 供应商 / 服务商 / 厂商 / 提供商 | The original is split four ways, so the English stays. | approved (P1) |
| server (PenguinHarness) | **服务端** | noun: the PenguinHarness server process. A machine that serves is 服务器 | — | 服务端 is PenguinHarness's server; 服务器 only for a machine that serves. | approved (P1) |
| memory | **记忆** | noun (agent memory; RAM is 内存) | — |  | approved (P1) |
| always-ask / allow-reads / allow-edits / auto-review / allow-all (deny-all) | **总是询问 / 放行只读 / 放行编辑 / 自动审查 / 全部放行（全部拒绝）** | names of the permission modes, which decide how much an agent does without asking (Permission modes pattern) | — | 总是询问 keeps 总是: it is a mode name, not a scope button (始终允许). The original's mode names are "Approve everything" / "Approve read-only" (packages/web/src/lib/strings-en.ts approvalModeNames); a batch button "Approve all" is a decision, 全部批准. The kit's mode names (Permission modes pattern): Always ask 总是询问, Allow reads 放行只读, Allow edits 放行编辑, Auto-review 自动审查 (a model checks each call), Allow all 全部放行. Allow here is a mode letting calls through, so it takes 放行, not 允许. | approved (D2) |
| blocked (by a deny rule) | **已拦截** | resolved state when a deny rule matches and nobody is asked; 已拒绝 is a person's deny | 自动拒绝 for a call a rule blocked | Blocked by `{rule}` → 已被 `{rule}` 拦截. A bare "Blocked by" is the first half of a sentence split around a code span; its zh half carries 拦截. | proposed |
| API key | **API 密钥** | noun: a provider's secret key | API 令牌 / API Key (令牌 stays for tokens) |  | proposed |
| popover | **弹出层** | noun: the Popover component; pair as 弹出层 Popover | 弹出框\|气泡卡片 for popover |  | proposed |
| sheet | **侧边面板** | noun: the Sheet component (a panel from an edge); pair as 侧边面板 Sheet. The dock is Dock, not 侧边面板 | 抽屉面板 for sheet | A sheet from the bottom edge (on a phone) is 底部面板. | proposed |
| alert dialog | **警示对话框** | noun: the AlertDialog component; pair as 警示对话框 Alert dialog | 警告对话框 for alert dialog |  | proposed |
| collapsible | **折叠面板** | noun: the Collapsible component | — |  | proposed |
| callout | **提示块** | noun: an Alert used in page content; pair as 提示块 Alert | — |  | proposed |
| banner | **横幅** | noun: AlertBanner, a notice that owns a row | — |  | proposed |
| compaction | **压缩** | noun and verb: replacing the context with a summary (压缩上下文, 已压缩上下文); the Compaction component | 压实\|紧缩\|精简上下文 for compaction |  | proposed |
| pin (to the context) | **固定** | verb: keep a file or instruction word for word through every compaction (固定到上下文, 已固定) | 置顶\|钉住 for pinning context |  | proposed |
| citation | **引用** | noun: a numbered marker tying a claim to its source; the Citation component. The source itself is 来源 | 引文\|脚注 for citation |  | proposed |
| stop (a run) | **停止** | verb, button, resolved state (已停止): ends the run; what was done is kept | 终止 for stopping a run |  | proposed |
| steer (a run) | **引导** | verb: send a message while the agent works, read at its next step | 插话 for steering |  | proposed |
| needs you | **需要你处理** | status of a background task that waits for the person | — |  | proposed |
| background (task) | **后台** | a run the person left; the action is 转到后台 (Run in background) | — |  | proposed |
| limit (cost) | **上限** | the most a session or run may spend; at it the run pauses | 限额 for a cost limit |  | proposed |
| field | **字段** | noun: a form field and the Field component; pair as 字段 Field | 栏位 / 表单项 for a field |  | proposed |
| dialog | **对话框** | noun: the Dialog component; pair as 对话框 Dialog | 弹窗 / 弹框 for a dialog |  | proposed |
| empty state | **空状态** | noun: the Empty component and what a view shows with nothing in it | 空白页 / 缺省页 for an empty state |  | proposed |
| skeleton | **骨架屏** | noun: the Skeleton component, a placeholder in the shape of the content | 骨架图 / 占位图 for a skeleton |  | proposed |
| read-only | **只读** | adjective: a value that can be read and copied but not changed | 唯读 for read-only |  | proposed |
| keyboard shortcut | **快捷键** | noun: a key or key combination that runs an action | 热键 for a keyboard shortcut |  | proposed |
| sandbox | **沙箱** | noun: an isolated place where a session or a preview runs | 沙盒 for a sandbox |  | proposed |
<!-- /glossary:terms -->

## Typography

The rules come from sparanoid's 中文文案排版指北 and Ant Design (both MIT).
[AutoCorrect](https://github.com/huacnlee/autocorrect) (MIT) checks spacing and punctuation. It
ships on npm as WebAssembly (`@huacnlee/autocorrect`), so it runs offline on every platform.

<!-- glossary:typography -->
| Rule | Checked by |
|---|---|
| When no Chinese term is settled — products disagree, the original PenguinHarness is split, or the Chinese is ambiguous — keep the English term, in its usual capitalisation, spaced from Chinese (Agent, Token, 设计 Token, MCP Server, Dock, Harness, Project, Trace, Provider). | the term table: accept and forbidden on each kept-English term |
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
| auto-approve | 自动放行 | Agrees | “Auto-approved” → 自动放行 (agent.permissionReadDescription, agent.mcpPermissionReadDescription); 自动批准 appears only in docs (5). | `packages/web/src/lib/strings.ts:2277 自动放行` |
| tool call | 工具调用 | Agrees | Web App pairs 7 of 8; 工具调用 260× overall. | `packages/web/src/lib/strings.ts:2284 为每次工具调用写一句说明` |
| context window | 上下文窗口 | Agrees | Web App pairs 3 of 3; 上下文窗口 88×, 上下文长度 1×. |  |
| token (LLM unit) | Token | Partly | Case is mixed: Token 564× vs token 410× (docs prefer lowercase). Web App pairs: Token 22, token 13, 令牌 1. | `packages/web/src/lib/strings.ts:4852 输入 tokens` |
| design token | 设计 Token / 主题 Token | Partly | The research table does not cover it. The component gallery, which the kit site replaces, uses 令牌 throughout (packages/ui-gallery/src/strings.ts, 14×), and so does the Web App's theme-pack page. The kit site today writes “主题 token”. | `packages/ui-gallery/src/strings.ts:1186 当前主题的图表令牌` |
| access token / API token | 令牌 | Agrees | 令牌 is used for auth tokens (desktop one-time token, CLI session token). |  |
| prompt | 提示词 | Agrees | 提示词 448×; bare 提示 for a prompt 0× in the Web App pairs. | `packages/web/src/lib/strings.ts:38 润色提示词` |
| system prompt | 系统提示词 | Agrees | Web App pairs 7 of 7; 系统提示词 106×, 系统提示 3× (landing, gallery). |  |
| model | 模型 | Agrees | Web App pairs 187 of 188. |  |
| run | 运行 | Mostly agrees | Web App pairs: 运行 55, 执行 16, 跑 3 of 94. 执行 is used for commands and actions: “Run plugin action” → 执行插件操作, “Enter to run” → Enter 执行. | `packages/web/src/lib/strings.ts:936 执行插件操作` |
| plan mode | 计划模式 | Agrees | 计划模式 9× (the plan plugin in docs/plugins and docs/skills); no Plan 模式 or 规划模式. | `packages/docs/content/plugins.zh.md:90 计划模式` |
| plan (billing) | 套餐 | — | No billing plans in the original. |  |
| checkpoint | 检查点 | Agrees | No checkpoint UI in the original. Docs use 检查点 for compaction checkpoints (6×). Version rollback is 回滚 (harnessHistory.rollback); withdrawing a queued message is 撤回. | `packages/docs/content/agent-loop.zh.md:426 压缩检查点` |
| rewind | 回退 | Agrees | 回退 72× (docs); “reverted” → 已回退 in chat.workspaceDirInvalid. | `packages/web/src/lib/strings.ts:4331 已回退` |
| thinking (status) | 思考中… | Agrees | “Thinking” → 思考 (chat.thinking, traces.kindThinking); the component gallery has 思考中 / 正在思考. | `packages/web/src/lib/strings.ts:4699 思考` |
| reasoning effort / thinking level | 思考等级 | Agrees | “Thinking level” → 思考等级 everywhere in the product: Web App pairs 10 of 10, 179× overall. 推理强度 10× (one blog post and docs); 思考强度 21× (landing). | `packages/web/src/lib/strings.ts:4273 思考等级` |
| MCP server | MCP Server | Partly | Web App pairs: MCP 服务器 13 (plugins pages), MCP Server 8 (agent settings MCP tab). Docs: MCP Server 81, MCP 服务器 15. | `packages/web/src/lib/strings.ts:2289 添加 MCP Server` |
| workbench | 工作台 | Agrees | Web App pairs 58 of 61 (Workbench kept in English 5×). 工作台 723× overall. | `packages/web/src/lib/strings.ts:633 此会话工作台暂不可用` |
| machine | 机器 | Agrees | Web App pairs 110 of 120 (主机 1). |  |
| dock | Dock | Partly | The Web App does not name the dock: “Right sidebar” → 右侧栏, “Bottom panel” → 下侧栏, a dock tab → 面板. 停靠栏 12× (landing 6, ui-gallery 4). | `packages/web/src/lib/strings.ts:668 右侧栏` |
| tooltip | 工具提示 |  |  |  |
| toast | Toast | Agrees | The Web App and the kit say Toast in Chinese UI and docs. | `packages/kit-site/src/content/components/toast.mdx` |
| harness | Harness | Agrees | Kept in English everywhere; the writing skill (zh-style.md) bans 夹具 / 线束 / 挽具. | `.agents/skills/penguin-harness-writing/reference/zh-style.md` |
| plugin | 插件 | Agrees | Web App pairs 118 of 121; 插件 2 070× overall. |  |
| theme pack | 主题包 | Agrees | Web App pairs 16 of 16. |  |
| safe mode (rescue) | 安全模式 | Agrees | rescue.* in the Web App: “Safe mode” → 安全模式; “rescue” is only an internal name. | `packages/web/src/lib/strings.ts:1184 已在安全模式` |
| skill | 技能 | Agrees | Web App pairs: 技能 57, Skill 8 of 68. |  |
| project | Project | — | Web App pairs: Project 78, 项目 24 of 103. | `packages/web/src/lib/strings.ts:2059 当前 Project 还没有智能体` |
| task | 任务 | Agrees | Web App pairs: 任务 41, Task 4 of 46. |  |
| trace | Trace | Mostly agrees | Web App pairs: Trace 21, 轨迹 5 of 25. |  |
| provider | Provider | Partly | Web App pairs: 供应商 7, 服务商 3, 厂商 3, 提供商 1 of 18. 供应商 376× overall. |  |
| server (PenguinHarness) | 服务端 | — | Web App pairs for “server”: 服务端 133, 服务器 47 of 230. |  |
| memory | 记忆 | Agrees | Web App pairs: 记忆 42 of 48. |  |
| always-ask / allow-reads / allow-edits / auto-review / allow-all (deny-all) | 总是询问 / 放行只读 / 放行编辑 / 自动审查 / 全部放行（全部拒绝） | Agrees | 放行 is the original's word for an approval mode letting calls through: Web App, docs (chat, agents, concepts, agent-api) and four blog posts. | `packages/web/src/lib/strings.ts:4601 全部放行` |
| blocked (by a deny rule) | 已拦截 | Agrees | New with the tool approval pattern. | `packages/kit-site/src/content/patterns/tool-approval.mdx` |
| API key | API 密钥 | Agrees | The Web App's provider settings say API 密钥. | `packages/kit-site/src/site/pattern-art.tsx` |
| popover | 弹出层 | Agrees | Added with the Patterns pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/choosing-a-surface.zh.mdx` |
| sheet | 侧边面板 | Agrees | Added with the Patterns pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/choosing-a-surface.zh.mdx` |
| alert dialog | 警示对话框 | Agrees | Added with the Patterns pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/choosing-a-surface.zh.mdx` |
| collapsible | 折叠面板 | Agrees | Added with the Patterns pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/choosing-a-surface.zh.mdx` |
| callout | 提示块 | Agrees | Added with the Patterns pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/choosing-a-surface.zh.mdx` |
| banner | 横幅 | Agrees | Added with the Patterns pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/choosing-a-surface.zh.mdx` |
| compaction | 压缩 | Agrees | Added with the agent Patterns pages (context window, sub-agents, reasoning, citations). | `packages/kit-site/src/content/patterns/context-window.zh.mdx` |
| pin (to the context) | 固定 | Agrees | Added with the agent Patterns pages (context window, sub-agents, reasoning, citations). | `packages/kit-site/src/content/patterns/context-window.zh.mdx` |
| citation | 引用 | Agrees | Added with the agent Patterns pages (context window, sub-agents, reasoning, citations). | `packages/kit-site/src/content/patterns/citations.zh.mdx` |
| stop (a run) | 停止 | Agrees | Added with the Interrupting pattern; the Web App stops a run with 停止. | `packages/kit-site/src/content/patterns/interrupting.zh.mdx` |
| steer (a run) | 引导 | Agrees | Added with the Interrupting pattern (VS Code: Steer with Message). | `packages/kit-site/src/content/patterns/interrupting.zh.mdx` |
| needs you | 需要你处理 | Agrees | Added with the Background tasks pattern. | `packages/kit-site/src/content/patterns/background-tasks.zh.mdx` |
| background (task) | 后台 | Agrees | Added with the Background tasks pattern. | `packages/kit-site/src/content/patterns/background-tasks.zh.mdx` |
| limit (cost) | 上限 | Agrees | Added with the Cost and usage pattern. | `packages/kit-site/src/content/patterns/cost-and-usage.zh.mdx` |
| field | 字段 | Agrees | Added with the General pattern pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/forms.zh.mdx` |
| dialog | 对话框 | Agrees | Added with the General pattern pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/destructive-actions.zh.mdx` |
| empty state | 空状态 | Agrees | Added with the General pattern pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/empty-states.zh.mdx` |
| skeleton | 骨架屏 | Agrees | Added with the General pattern pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/loading.zh.mdx` |
| read-only | 只读 | Agrees | Added with the General pattern pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/disabled-and-read-only.zh.mdx` |
| keyboard shortcut | 快捷键 | Agrees | Added with the General pattern pages, which pair each component name with this word (DESIGN.md R13). | `packages/kit-site/src/content/patterns/keyboard-shortcuts.zh.mdx` |
| sandbox | 沙箱 | Agrees | Added when a Field demo said 沙盒 beside 沙箱 on the same page; the demos and HTML Preview already say 沙箱. | `packages/kit-site/src/examples/zh.json "Run sessions in a sandbox"` |
<!-- /glossary:original -->

Other checks of the original:

- **你 / 您:** 您 appears 0 times in the original's Chinese and 你 appears 1 483 times. Agrees.
- **Ellipsis:** “…” appears 568 times. ASCII `...` appears 21 times, almost all in code or
  commands. Agrees.
- **Spacing:** the writing skill already requires the space, and the docs follow it. The Web App
  joins interpolated names straight onto Chinese (`在{0}上执行`) because the value may itself be
  Chinese. The checker does not flag a `{placeholder}`.

## Decisions

The user's rulings on the terms where the original product disagreed with the approved table, and on
PenguinHarness's own terms. The rule behind them: if no Chinese term is settled, keep the English.

<!-- glossary:decisions -->
### D1. agent

- **Decision:** “Agent” everywhere, navigation and page titles included. 智能体 and 代理 (for agent) are forbidden. Sub-agent is 子 Agent. PenguinHarness's own nav label 智能体 changes to Agent in P4.
- **Reason:** The original is split (智能体 for the surface, Agent in prose) and does not keep its own split, and the field is split three ways. No Chinese is settled, so the English stays.
- **Original product:** A deliberate, documented split: 「智能体」 names the surface (the Agents nav entry and page, the grouping option, the panel), and “Agent” stays in running text (header of packages/web/src/lib/strings.ts; the writing skill copies 「智能体」 as a UI label). Web App pairs: Agent 220, 智能体 46 of 277. Docs and blog posts use Agent ≈2 900× and 智能体 135×. Sub-agent is 子 Agent 346× and 子智能体 8×.
- **Terms:** agent, sub-agent

### D2. approval modes and auto-approve

- **Decision:** Keep the original's 放行 family: 全部放行 / 放行只读 / 全部拒绝 / 总是询问, and auto-approved → 自动放行. 批准 is for the decision (批准 button, 已批准). 允许 is for scope buttons (仅本次允许 / 本会话内允许 / 始终允许).
- **Reason:** 放行 is established and consistent across the Web App, docs and posts, and precise: it lets a call through without a decision.
- **Original product:** The tool-call button is “Allow” → 允许 and the resolved state is 已批准, which match the table. But the four approval modes are 全部放行 / 放行只读 / 全部拒绝 / 总是询问, and “auto-approved” is 自动放行. That wording is used the same way in the Web App, the docs (chat, agents, concepts, agent-api, configuration) and four blog posts.
- **Terms:** approve, allow (scope), always allow, auto-approve, always-ask / allow-reads / allow-edits / auto-review / allow-all (deny-all)

### D3. reasoning effort

- **Decision:** 思考等级; the English label is “Thinking level”.
- **Reason:** The product says 思考等级 on every surface (10 of 10 Web App pairs, 179× overall).
- **Original product:** 思考等级, used the same way throughout the product: the Web App's composer, Project defaults, company mode and API settings (10 of 10 pairs, 179× overall). The English is “Thinking level”. 推理强度 appears 10×, in one blog post and in docs.
- **Terms:** reasoning effort / thinking level

### D4. Token

- **Decision:** Token, capital T, for the LLM unit. 令牌 only for auth and access tokens.
- **Reason:** The original contradicts itself on case; capital T matches Agent and the Web App's own dictionary note.
- **Original product:** Mixed: Token 564× and token 410× (the docs mostly lowercase). The Web App writes 输入 tokens / 压缩阈值（token） next to 总 Token. 令牌 is used for auth tokens (desktop one-time token, CLI session token), which agrees with the table.
- **Terms:** token (LLM unit)

### D5. design token

- **Decision:** Keep English: 设计 Token / 主题 Token. 令牌 only for auth and access tokens. The checker tells the senses apart by the English: design token or theme token vs access token or API token.
- **Reason:** The Chinese is ambiguous: 令牌 also means an auth token.
- **Original product:** The component gallery that the kit site replaces says 令牌 for design tokens throughout (14×: 图表令牌, 进出令牌, 布局令牌), and so does the Web App's theme-pack page (主题包没有写的令牌与配方). The kit site today writes 主题 token.
- **Terms:** design token, access token / API token

### D6. run

- **Decision:** 运行 by default. 执行 is allowed when the English says execute, or the object is a command or action.
- **Reason:** The original keeps 执行 for commands and actions (执行命令, 执行插件操作), and that is idiomatic.
- **Original product:** 运行 55, 执行 16 of 94 Web App pairs. 执行 is kept for commands and actions: 执行插件操作, Enter 执行, 执行命令.
- **Terms:** run

### D7. MCP server

- **Decision:** Keep English: MCP Server. MCP 服务器 and MCP 服务 are forbidden.
- **Reason:** The original is split between screens (MCP 服务器 13, MCP Server 8) and the docs lean English, so no Chinese is settled.
- **Original product:** Split by screen: the Web App's plugin pages say MCP 服务器 (13), and the agent settings MCP tab keeps MCP Server (8). The docs use MCP Server 81× and MCP 服务器 15×.
- **Terms:** MCP server

### D8. session and workspace

- **Decision:** 会话 (never the English “Session”) for a session and 工作区 for a workspace in the kit and app UI. The d1 review narrowed which thing is a session: the technical container (its id, API, logs, a per-session scope) is a session, 会话; the chat people open and read is a conversation, 对话. The penguin.ooo docs prose may keep its own rule (English in prose); this checker does not read it.
- **Reason:** The original UI already uses 会话 and 工作区 most of the time; the English forms there are drift.
- **Original product:** The Web App's UI mostly agrees: for “session” 会话 73, English “Session” 33 and 对话 6 of 108; for “workspace” 工作区 36 and Workspace 7 of 45. Docs and blog prose follow the writing skill, which keeps the English: Session 780× vs 会话 500×, Workspace 184× vs 工作区 41×. The Web App also renders “conversation” as 会话 in 38 of 169 strings.
- **Terms:** session, workspace

### P1. PenguinHarness's own terms

- **Decision:** Keep 工作台, 机器, 插件, 主题包, 技能, 任务, 记忆. English, because no Chinese is settled: Dock (not 停靠栏), Harness, Project, Trace (not 轨迹), Provider (供应商 / 服务商 / 厂商 / 提供商 are split). 服务端 for PenguinHarness's server. 安全模式 for rescue mode.
- **Reason:** The same rule: where the original and the field agree, the Chinese stays; where they do not, the English does.
- **Terms:** workbench, machine, dock, harness, plugin, theme pack, safe mode (rescue), skill, project, task, trace, provider, server (PenguinHarness), memory
<!-- /glossary:decisions -->

### Web App rulings from the d1 review (D7)

Ruled by the lead on 2026-12-14 for the Web App's own copy. They are written here by hand: the
checker reads the kit site's Chinese, not the Web App's dictionaries, so it does not enforce them
there. The one that narrows rows of the table above (conversation and session) is in
`glossary.json`: where the English says “conversation” or “chat” the Chinese is 对话, where it
says “session” it is 会话.

| Thing | en | zh | Not |
|---|---|---|---|
| Bringing an app, plugin or the product to a newer version | Update | 更新 | 升级 / Upgrade |
| An entry of the App Center | app | 应用 | 工作台 / workbench on the App Center page (工作台 stays the name of the surface an Agent hosts) |
| A set of apps on the App Center | group | 分组 | 文件夹 / folder |
| A chat with an Agent, as people see it (sidebar, shortcuts, search, titles) | conversation | 对话 | 会话 for a chat (「搜索对话」, not 「搜索会话」) |
| The technical session: its id, API and log wording | session | 会话 | 对话 for the session id |
| A budget that has stopped work | Budget paused | 预算已暂停 | 预算暂停 / 已暂停 alone |
| The tabbed side or bottom panel | Dock | Dock | A second name for it on the same surface. 右侧栏 / 下侧栏 only name its two positions (the toggles), never the thing |

## Needs the user

Terms where the original product's established usage disagrees with the table and the user has not
ruled. Each lists the case for both sides and a recommendation.

<!-- glossary:pending -->
None open.
<!-- /glossary:pending -->
