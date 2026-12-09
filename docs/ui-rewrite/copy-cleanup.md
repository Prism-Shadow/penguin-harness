# Copy cleanup: secondary text in the kit and the site

Date: 2026-12-09. Rules: `packages/kit/DESIGN.md` §Voice, "Secondary text earns its place" (R1–R12). Research: [research-redundant-text.md](research-redundant-text.md). Plan: [progress.md](progress.md) §P3.4.

This is the work list, not the work. It runs after the two v2 fixers and the patterns builder have merged, since they are editing the same demos, blocks and `src/examples/zh.json`. Line numbers are from `content/rt` at 1dc6167c0 and will have moved; find each entry by its file and its text.

## How to run it

1. Work section by section. Each row says **delete**, or gives the new en and zh text. A deleted `CardDescription` takes its import with it when it was the last one in the file.
2. Demo copy is translated through `src/examples/zh.json`: add the new key with its Chinese, and drop the old key (`check-demo-zh.mjs` fails on a stale one).
3. After each section run `pnpm --filter @prismshadow/penguin-kit-site run test`. `node scripts/check-copy.mjs --verbose` lists what is left; when a blocking entry is fixed, it shows as stale, and `node scripts/check-copy.mjs --update-baseline` drops it.
4. Done means `scripts/copy-baseline.json` has no entries, and the warnings for 36, 40 and 41 hold only lines that were kept on purpose (each with a `copy-ignore-next-line <id>` and the reason).

## Size

| Section | Lines | Delete | Rewrite | Keep |
|---|---|---|---|---|
| 1. Home cards (`src/cards/content.ts`) | 14 | 3 | 5 | 6 |
| 2. Charts (`src/charts`, 41 files, and `chart-demo`) | 42 | 2 | 39 | 1 |
| 3. Blocks (`src/blocks`) | 24 | 11 | 6 | 7 |
| 4. Site pages (`src/pages`) | 4 | 0 | 4 | 0 |
| 5. Demos: placeholder copy ported from upstream (`src/examples`) | 66 | 35 | 31 | 0 |
| 6. Demos: the other `CardDescription`s | 24 | 3 | 4 | 17 |
| **Total** | **174** | **54** | **89** | **31** |

Rows count lines: a row marked ×n counts n, and a keep row that lists several keys counts once. A rewrite that retitles a card and drops its description counts as one rewrite.

Counted by element, the site has 93 `<CardDescription>`s in 75 files (the research's 271 also counted imports and closing tags): 41 in charts, 30 in 26 demos, 8 in six blocks, 11 on the home cards, and 3 in `src/stress/data.tsx`, which are worst-case fixtures and stay. Sections 1–3, 5 and 6 cover all the others.

The 8 blocking entries in `scripts/copy-baseline.json` today, all check 38, are rows 3.1 (en, zh), 5.1, 5.5 (en, zh), 5.6 (en, zh) and 5.8 (zh).

## 1. Home cards: `src/cards/content.ts`

The verdicts are those of the research (§5), now with the text.

| # | Key | Now (en / zh) | Rule | Action: new en / zh |
|---|---|---|---|---|
| 1.1 | `sessions.description` | "What your agents are working on." /「Agent 们正在做的事。」 | R1 | **delete** |
| 1.2 | `approval.description` | "The agent wants to run this in penguin-harness." /「Agent 想在 penguin-harness 里运行它。」 | | keep (where it runs) |
| 1.3 | `usage.description` | "This week, all sessions." /「本周，所有会话。」 | | keep (scope) |
| 1.4 | `composer.description` | "Describe the task. The agent asks before it writes outside the project." /「描述任务。Agent 要写项目以外的文件前会先问你。」 | R3 | "The agent asks before it writes outside the project." /「Agent 写项目以外的文件前会先问你。」(the placeholder already asks for the task) |
| 1.5 | `machines.description` | "Where sessions run." /「会话在哪里运行。」 | R1 | "1 offline" /「1 台离线」(state: gpu-runner is offline), derived from the items so the worst case stays true |
| 1.6 | `permissions.title` + `.description` | **Permissions** / "What agents may do without asking." /「权限」/「Agent 不用问就能做的事。」 | R11 | title "Allowed without asking" /「无需询问即可执行」; description **delete** |
| 1.7 | `permissions.items[0].description` | "Always allowed." /「始终允许。」 | R10 | **delete** (the switch shows it) |
| 1.8 | `permissions.items[1].description` | "Commands listed in the project config." /「限项目配置里列出的命令。」 | | keep (constraint) |
| 1.9 | `permissions.items[2].description` | "Asks every time when off." /「关闭时每次都会询问。」 | | keep (consequence) |
| 1.10 | `activity.description` (Sessions this week) | "Runs started per day" /「每天开始的运行次数」 | | keep (unit) |
| 1.11 | `changes.title` + `.description` | **Changes** / "Waiting for your review." /「改动」/「等你审查。」 | R11 | title "Changes to review" /「待审查的改动」; description **delete** |
| 1.12 | `agent.description` | "A preset for sessions you start often." /「把常用的会话设置存成预设。」 | R1 | **delete** |
| 1.13 | `budget.title` + `.description` | **Spend by project** / "This month, by agent." /「各项目花费」/「本月，按 Agent 统计。」 | contradiction | keep the title; description "This month" /「本月」 |
| 1.14 | `controls.note` | "Note for the agent" /「给 Agent 的备注」 | | keep (a placeholder, not a description) |

After this, 6 of the 12 cards carry a description (approval, usage, composer, machines, activity, budget), half rather than most, and check 40 stops warning on `cards/index.tsx`.

## 2. Charts: `src/charts/*.tsx`

Every chart card is titled by its *type* ("Area Chart - Stacked") and described by its real title ("Sessions run in the last 6 months", 31 times). The type already heads the chart's section on /charts and stays in the file's `export const title`, so the card takes the data's name as its title and keeps scope as the description (R1, R9, check 41). The charts are not translated yet (`pages/charts.tsx`); the zh column is for when they are, and goes into `src/examples/zh.json` with them.

| # | Files | Title now | New title (en / zh) | New description (en / zh) |
|---|---|---|---|---|
| 2.1 | `area-default`, `area-linear`, `area-step`, `bar-default`, `bar-horizontal`, `bar-label`, `line-default`, `line-dots`, `line-label`, `line-linear`, `line-step`, `radar-default`, `radar-dots` (13) | "Area Chart", "Bar Chart - Label", … | "Sessions per month" /「每月会话数」 | "Last 6 months" /「最近 6 个月」 |
| 2.2 | `area-gradient`, `area-legend`, `area-stacked`, `bar-multiple`, `bar-stacked`, `line-multiple`, `radar-lines-only`, `radar-multiple` (8) | "Area Chart - Gradient", … | "Sessions and approvals" /「会话与审批」 | "Per month, last 6 months" /「按月，最近 6 个月」 |
| 2.3 | `bar-negative` | "Bar Chart - Negative" | "Change in sessions" /「会话数变化」 | "Against the month before" /「与上月相比」 |
| 2.4 | `pie-simple`, `pie-donut`, `pie-donut-text`, `pie-label`, `pie-legend`, `radial-simple`, `radial-grid`, `radial-label` (8) | "Pie Chart", "Radial Chart - Grid", … | "Sessions by model" /「各模型会话数」 | "Last 6 months" /「最近 6 个月」 |
| 2.5 | `radial-text` | "Radial Chart - Text" | "Opus sessions" /「Opus 会话数」 | "Last 6 months" /「最近 6 个月」 |
| 2.6 | `area-interactive` | `{title}` / "Sessions running and waiting for approval, per day" | "Running and waiting sessions" /「运行中和等待审批的会话」 | "Per day" /「按天」(the range is in the select beside it, R9) |
| 2.7 | `tooltip-default`, `tooltip-icons`, `tooltip-label-formatter`, `tooltip-line-indicator`, `tooltip-no-indicator` (5) | "Tooltip - Default", … / "Running and waiting sessions per day" | "Running and waiting sessions" /「运行中和等待审批的会话」 | "Per day" /「按天」 |
| 2.8 | `scatter-default` | "Scatter Chart" / "Session length against output tokens" | "Session length against output tokens" /「会话时长与输出 Token」 | **delete** |
| 2.9 | `scatter-multiple` | "Scatter Chart - Multiple" / "Time to first token against prompt size" | "Time to first token against prompt size" /「首 Token 延迟与提示词长度」 | **delete** |
| 2.10 | `sparkline-default` | "Sparkline" / "The last 12 days" | "Daily activity" /「每日活动」 | "Last 12 days" /「最近 12 天」 |
| 2.11 | `sparkline-area` | "$46.20" / "Model spend this week" | keep (a stat: the value is the title, the description names it) | keep |
| 2.12 | `chart-demo` (in `src/examples`) | "Interactive bar chart" / "Showing total visitors for the last 3 months" | "Sessions per day" /「每日会话数」 | "Last 3 months" /「最近 3 个月」 |

Rows 2.1–2.7, 2.10 and 2.12 are the 39 rewrites, 2.8 and 2.9 the deletes (the description becomes the title), and 2.11 the keep. After this, check 41 has no chart group left; the repeated "Last 6 months" is scope, which is what a description is for, and it repeats because the charts are variants of one dataset.

## 3. Blocks: `src/blocks`

| # | Block, key | Now (en / zh) | Rule | Action: new en / zh |
|---|---|---|---|---|
| 3.1 | `settings-page` `lead` | "Manage your profile, how the app looks and how agents behave." /「管理你的个人资料、应用外观以及智能体的行为。」 | R2 (blocking 38) | **delete** |
| 3.2 | `settings-page` `leads.profile` | "How you appear on shared sessions and where summaries go." /「你在共享会话里的显示方式，以及摘要发往哪里。」 | R1, R9 | **delete** (the two hints below say both) |
| 3.3 | `settings-page` `leads.appearance` | "How the app looks on this device." /「这台设备上应用的外观。」 | R1 | "Saved on this device" /「只保存在这台设备上」 |
| 3.4 | `settings-page` `leads.agents` | "What new sessions start with and what agents may do alone." /「新会话的默认设置，以及智能体可以自行做的事。」 | R1 | **delete** |
| 3.5 | `settings-page` `leads.notifications` | "When the app should get your attention." /「应用何时需要提醒你。」 | R1 | **delete** |
| 3.6 | `settings-page` `densityHint` | "Fit more sessions and messages on a screen." /「一屏显示更多会话和消息。」 | R4 | **delete** |
| 3.7 | `settings-page` `approvalsHint` | "What an agent may do without asking you first." /「智能体无需先问你就能做的事。」 | R3 | **delete** (the three options say it) |
| 3.8 | `settings-page` `nameHint`, `emailHint`, `modelHint`, `approvalModes[].hint`, `notify*Hint`, `resetHint` | | | keep (audience, consequence) |
| 3.9 | `settings-dialog` `description` (sr-only) | "Change how PenguinHarness looks and runs agents." /「调整 PenguinHarness 的外观和运行智能体的方式。」 | R1 | **delete**, and drop the `DialogDescription` (the title names the dialog; Base UI needs no description) |
| 3.10 | `settings-dialog` `workspaceHint`, `modelHint`, `enterHint`, `resumeHint`, `crashHint`, `folderHint` | | | keep |
| 3.11 | `dashboard` `filtersLead` | "Narrow the usage to the work you care about." /「只看你关心的那部分用量。」 | R1, R2 | **delete** |
| 3.12 | `dashboard` `recent` + `recentLead` | **Recent sessions** / "The sessions that used the most this period" /「最近的会话」/「本周期用量最多的会话」 | R11 | title "Top sessions this period" /「本周期用量最多的会话」; lead **delete** |
| 3.13 | `dashboard` `dailyLead`, `byModelLead`, stat `note`s | "Input and output, last 30 days", "Millions of tokens", … | | keep (scope, unit) |
| 3.14 | `login` `title` + `lead` | **Welcome back** / "Sign in to reach your sessions and machines." /「欢迎回来」/「登录后回到你的会话和机器。」 | R2 (Krug's happy talk) | title "Sign in" /「登录」; lead **delete** |
| 3.15 | `sub-page-bar` `lead` | "Tools and skills your agents can use in every session." /「智能体在每个会话里都能用的工具和技能。」 | R1 | **delete** |
| 3.16 | `sub-page-bar` `upToDateHint` | "Plugins update on their own when a session is not using them." | | keep (consequence) |
| 3.17 | `cleanup-review` `lead` | "Check what to delete. Nothing is removed until you confirm." /「勾选要删除的内容。确认之前什么都不会删。」 | R1 (first sentence), 39 | "Nothing is removed until you confirm." /「确认之前什么都不会删。」 |
| 3.18 | `cleanup-review` worktree `note` | "Removing a worktree deletes its uncommitted changes. Branches stay." | | keep (consequence) |
| 3.19 | `system-check` `lead` | "2 of 5 need you before agents can use this Mac." | | keep: the model subtitle |
| 3.20 | `status-page` `lead` | "Serves the app, the CLI and paired devices on port 7400." /「在 7400 端口为应用、CLI 和已配对的设备提供服务。」 | R1 (first half) | "Port 7400" /「端口 7400」 |
| 3.21 | `landing-hero` `lead` | "One window for every session on every machine: what each agent is doing, what it changed and what it is waiting for you to approve." (131 chars) | 39 | "Every session on every machine, in one window." /「所有机器上的所有会话，在一个窗口里。」 |
| 3.22 | `landing-bento` `lead` | "Built for people who keep their agents open all day beside their editor." /「为整天把智能体开在编辑器旁边的人而做。」 | R1 (marketing lead) | **delete** |
| 3.23 | `landing-feature-grid` `lead` | "The things that matter when several agents are running at once." /「同时运行好几个智能体时真正要紧的事。」 | R1 | **delete** |
| 3.24 | `dock-start-page` `body`, `session-list` `noMatchHint`/`noneOpenHint`, `filter-sidebar` `noneHint` | | | keep (state, one line plus action) |

Rows 3.8, 3.10, 3.13, 3.16, 3.18, 3.19 and 3.24 are the 7 keeps (one each, however many keys they list). The landing blocks are marketing surfaces: R1 still applies, but the hero lead stays as a single line.

## 4. Site pages: `src/pages`

| # | Page, key | Now | Rule | Action: new en / zh |
|---|---|---|---|---|
| 4.1 | `blocks.tsx` `lead` | "Whole screens composed from the kit: settings, checks, reviews, file browsers, dashboards and sign-in. Open one, read its source, copy it into your app." | R9, 39 | "Copy a whole screen into your app." /「把整个界面复制到你的应用里。」 |
| 4.2 | `charts.tsx` `lead` | "Ready-to-use charts built from the kit's Chart and Recharts, in the kit's chart colors. Copy one into your app." | R8, 39 | "Built on Recharts, in the kit's chart colors." /「基于 Recharts，使用组件库的图表配色。」 |
| 4.3 | `colors.tsx` `lead` | "Every color token of the kit, live in the current mode, ready to copy as a class name, a CSS variable, oklch, hex or rgb." | R9, 39 | "Live in the current mode." /「随当前明暗模式实时显示。」(the format select lists the formats) |
| 4.4 | `colors.tsx` `hint` | "Click a swatch to copy it. Components use these names, never a palette class like bg-blue-500." | R5-style instruction, 39 | "Components use these names, never a palette class like bg-blue-500." /「组件只用这些名字，从不用 bg-blue-500 这样的调色板类名。」(the swatch's own copy affordance says the rest) |

Row 4.4 deletes one sentence of two, so it counts as a rewrite.

## 5. Demos: placeholder copy ported from upstream (R12)

Agents copy demos. These strings are shadcn/ui's placeholders, or restate the title, or describe the demo instead of being UI copy.

| # | File | Title / label | Now | Action: new en / zh |
|---|---|---|---|---|
| 5.1 | `tabs-demo` | Settings | "Manage your account preferences and options. Customize your experience to fit your needs." (blocking 38) | **delete** |
| 5.2 | `tabs-demo` | Overview | "View your key metrics and recent project activity. Track progress across all your active projects." | "Last 30 days" /「最近 30 天」 |
| 5.3 | `tabs-demo` | Analytics | "Track performance and user engagement metrics. Monitor trends and identify growth opportunities." | "Compared with last month" /「与上月相比」 |
| 5.4 | `tabs-demo` | Reports | "Generate and download your detailed reports. Export data in multiple formats for analysis." | **delete** |
| 5.5 | `dialog-no-close-button` | | "This dialog doesn't have a close button in the top-right corner." (blocking 38) | **delete**; the demo's name says it |
| 5.6 | `dialog-sticky-footer` | Sticky footer | "This dialog has a sticky footer that stays visible while the content scrolls." (blocking 38) | **delete**, and replace the Lorem ipsum body with release notes, as in `dialog-scrollable-content` |
| 5.7 | `dialog-scrollable-content` | Scrollable content | "This is a dialog with scrollable content." + Lorem ipsum | title "Release notes" /「更新说明」; description **delete**; body: three short release-note paragraphs |
| 5.8 | `sheet-no-close-button` | | "This sheet doesn't have a close button in the top-right corner. Click outside to close." /「这个面板右上角没有关闭按钮，点击外部即可关闭。」(blocking 38, zh) | "Click outside to close." /「点击外部即可关闭。」 |
| 5.9 | `dialog-demo`, `sheet-demo`, `sheet-side` | Edit profile | "Make changes to your profile here. Click save when you're done." /「在这里修改你的个人资料，完成后点击保存。」 | **delete** (×3) |
| 5.10 | `card-demo`, `card-spacing` | Login to your account | "Enter your email below to login to your account" | title "Sign in" /「登录」; description **delete** (×2) |
| 5.11 | `accordion-card` | Subscription & billing | "Common questions about your account, plans, payments and cancellations." | **delete** |
| 5.12 | `input-group-in-card` | Card with input group | "This is a card with an input group." | title "Invite a teammate" /「邀请成员」; description "They get access to this project only." /「对方只能访问这个项目。」 |
| 5.13 | `input-group-textarea-examples` (×4), `input-group-with-tooltip` (×4), `input-group-with-addons` (×1), `input-group-with-kbd` (×1) | | "This is a description of the input group." /「这是输入组的描述。」 | in `input-group-textarea-examples`, "Up to 2,000 characters." /「最多 2000 字。」(×4); elsewhere **delete** (×6) |
| 5.14 | `popover-basic`, `popover-demo`, `popover-form` | Dimensions | "Set the dimensions for the layer." /「设置图层的尺寸。」 | **delete** (×3) |
| 5.15 | `radio-fields` (×4) | Enable Touch ID | "Enable Touch ID to quickly unlock your device." /「启用触控 ID，快速解锁你的设备。」 | "Your fingerprint never leaves this Mac." /「指纹数据不会离开这台 Mac。」 on the first; **delete** on the other three |
| 5.16 | `checkbox-demo` | Enable notifications | "You can enable or disable notifications at any time." | **delete** |
| 5.17 | `collapsible-settings` | Radius | "Set the corner radius of the element." | "In pixels, 0–24" /「单位 px，0–24」 |
| 5.18 | `field-input`, `input-field` | Username | "Choose a unique username for your account." | "3–20 characters; letters, digits and _" /「3–20 位，可用字母、数字和 _」(×2) |
| 5.19 | `field-responsive` | Name | "Provide your full name for identification" | **delete** |
| 5.20 | `field-select` | Department | "Select your department or area of work." | "Decides who reviews your requests." /「决定由谁审批你的请求。」 |
| 5.21 | `field-checkbox` | Sync desktop & documents folders | "Your Desktop & Documents folders are being synced with iCloud Drive. You can access them from other devices." | "Uses iCloud storage." /「占用 iCloud 存储空间。」 |
| 5.22 | `field-group` | Tasks | "Get notified when tasks you've created have updates. Manage tasks" | "Only tasks you created. [Manage tasks]" /「只限你创建的任务。[管理任务]」 |
| 5.23 | `field-group` | Responses | "Get notified when ChatGPT responds to requests that take time, like research or image generation." | "Only for replies that take longer than a minute." /「只在回复超过 1 分钟时通知。」 |
| 5.24 | `input-file` | Picture | "Select a picture to upload." | "PNG or JPG, up to 5 MB" /「PNG 或 JPG，最大 5 MB」 |
| 5.25 | `textarea-field` | Message | "Enter your message below." | **delete** |
| 5.26 | `input-group-block-start` (×2), `input-group-block-end` (×2) | Input, Textarea | "Header positioned above the input." … | **delete** (×4; the demo's name says where the addon sits) |
| 5.27 | `muted-item-group` (×2), `outline-item-group` (×2) | Item 1, Item 3 | "First item in muted group.", "Third item with icon." … | real rows: "README.md" /「README.md」 with "Edited 2 hours ago" /「2 小时前编辑」, and so on (×4) |
| 5.28 | `drawer-nested` | Drawer | "Open another drawer from the same direction." | **delete** |
| 5.29 | `drawer-swipe-handle` | Drawer | "Drawer with a swipe handle." /「带滑动手柄的抽屉。」 | **delete** |
| 5.30 | `select-align-item` | Align item | "Toggle to align the item with the trigger." /「开启后，选中项会与触发器对齐。」 | keep the label, description "The list opens over the trigger." /「列表在触发器上方打开。」 |
| 5.31 | `toggle-group-font-weight-selector` | Font weight | "Use font- to set the font weight." | **delete** |
| 5.32 | `alert-dialog-small`, `alert-dialog-small-media` | Allow accessory to connect? | "Do you want to allow the USB accessory to connect to this device?" /「是否允许该 USB 配件连接到此设备？」 | "It can read files on this device." /「它可以读取这台设备上的文件。」(×2) |
| 5.33 | `empty-card` | No projects yet | "You haven't created any projects yet. Get started by creating your first project." | **delete** (the button says it) |
| 5.34 | `empty-avatar` | User offline | "This user is currently offline. You can leave a message to notify them or try again later." /「该用户当前离线。你可以留言通知对方，或稍后再试。」 | "Leave a message; they'll see it when they're back." /「留言后，对方上线就能看到。」 |
| 5.35 | `empty-background` | | "You're all caught up. Tool calls that need your approval will appear here." | "Tool calls that need your approval show up here." /「需要你批准的工具调用会显示在这里。」 |
| 5.36 | `empty-demo` | | "Start a session to put an agent to work on this project. It will show up here while it runs." | "Start one to put an agent to work on this project." /「新建一个会话，让 Agent 开始处理这个项目。」 |
| 5.37 | `empty-input-group` | | "The page you're looking for doesn't exist. Try searching for what you need below." | "Try searching for it." /「试试搜索。」 |
| 5.38 | `spinner-empty` | | "Please wait while we process your request. Do not refresh the page." /「正在处理你的请求，请稍候，不要刷新页面。」 | "Don't refresh the page." /「请不要刷新页面。」 |
| 5.39 | `card-small` | `{featureName}` | "Weekly snapshots. No more manual exports." /「每周自动生成快照，无需再手动导出。」 | "Snapshots every Monday" /「每周一生成快照」 |
| 5.40 | `card-edge-to-edge` | Terms of service | "Review the terms before accepting the agreement." | **delete** |
| 5.41 | `textarea-invalid` | Message | "Please enter a valid message." /「请输入有效的消息。」 | "Enter at least 10 characters." /「至少输入 10 个字。」 |

Counted by line: 58 (the ×n rows count n). Kept on purpose, though check 36 flags them: `input-demo` ("Your API key is encrypted and stored securely": a consequence), `input-group-with-kbd` ("This username is available": state), `tag-input-demo` (a key instruction), `entity-card-demo` (a plugin's own description), `switch-invalid` (a constraint). `drawer-dialog` repeats its description because it renders the same form as a dialog and as a drawer; that repeat (check 41) stays.

## 6. Demos: the other `CardDescription`s

| # | File | Title | Description now | Action |
|---|---|---|---|---|
| 6.1 | `card-image` | Design systems meetup | "A practical talk on component APIs, accessibility, and shipping faster." | "Thursday 18:30, Hall B" /「周四 18:30，B 厅」 |
| 6.2 | `card-rtl` (ar, he) | Connect a machine | "Agents run commands on this machine after you approve." | keep (consequence) |
| 6.3 | `description-list-card` | Release 0.3.0 | "Published to the stable channel." | keep (state) |
| 6.4 | `input-otp-form` | Verify your login | "Enter the verification code we sent to your email address: m@example.com." | "Sent to m@example.com" /「已发送到 m@example.com」 |
| 6.5 | `message-scroller-demo` | Fix the flaky upload test | "Running on build-01" | keep (state) |
| 6.6 | `message-scroller-anchoring`, `-animation`, `-commands`, `-opening-position`, `-previous-context`, `-scrollable`, `-streaming`, `-visibility`, `-load-history` (9) | | "Choose which role settles near the top edge.", … | keep: each labels what its demo shows, which is docs copy (research §5, Demos) |
| 6.7 | `message-scroller-state` | Scroll state | "Read scroll state in JavaScript with the state hook." | **delete** (the code panel shows the hook) |
| 6.8 | `message-scroller-group-chat` | Group chat | "A group chat with several participants and an assistant. The Marker is marked as a turn." | "The Marker counts as a turn." /「Marker 算作一个轮次。」 |
| 6.9 | `card-demo`, `card-spacing`, `accordion-card`, `chart-demo`, `input-group-in-card`, `tabs-demo`, `collapsible-settings`, `card-small`, `card-edge-to-edge` | | | in section 5 or 2 |
| 6.10 | `drawer-snap-points`, `dialog-close-button`, `alert-dialog-basic`, `drawer-demo` | | "Drag the drawer to snap…", "Anyone who has this link will be able to view this.", "This action cannot be undone…", "We'll prepare your order…" | keep the first three (instruction, consequence, irreversibility); **delete** "We'll prepare your order as soon as possible." in `drawer-demo` |
| 6.11 | `alert-dialog-destructive` | Delete chat? | "This will permanently delete this chat conversation. View Settings to delete any memories saved during this chat." | "Memories saved during it stay. [View settings]" /「其间保存的记忆会保留。[查看设置]」 |
| 6.12 | `entity-card-demo` | Charts | "Draws bar, line and pie charts from data in the conversation." | keep (see section 5) |
| 6.13 | `questionnaire-card` | What should the agent work on? | "Choose the task that should be handled next." | **delete** |
| 6.14 | `questionnaire-card` | What should the final handoff include? | "Pick the level of detail needed for review." | keep (who reads it: the reviewer) |

Counted by line: 24 (row 6.6 counts 9, 6.9 none, 6.10 four). Deletes: 6.7, 6.13 and the `drawer-demo` line in 6.10; rewrites: 6.1, 6.4, 6.8 and 6.11; the rest are kept.

## After the cleanup

- `scripts/copy-baseline.json` is empty: delete its `entries`, keep the file, and the gate holds every new 37 and 38.
- Recheck the counts with `node scripts/check-copy.mjs --verbose`; the 36 and 41 warnings left should be the keeps named above.
- The original app's ~240 explanation points (`packages/web/src/lib/strings*.ts`, `library/*/src/web`) are P4 work; the ai-slop scanner's tells 36–41 give their numbers.
