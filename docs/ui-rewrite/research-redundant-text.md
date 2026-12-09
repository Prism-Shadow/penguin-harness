# Redundant explanatory text: community feedback, norms, rules, audit, enforcement

Date: 2026-12-09. Scope: PenguinHarness `ui-rewrite` branch. No tracked files were changed.
Working files used for counting (scratchpad, not deliverables): `web-strings.json` (all 4,364 en/zh Web App strings flattened), `uses-resolved.txt` (146 `hint=` / `description=` / `info=` call sites resolved to their strings).

---

## 1. Community feedback

### What people complain about

Reddit and X refused automated fetches, so the Reddit sentiment below comes second-hand. Hacker News was read through the Algolia API.

| Theme | Kind | Independent sources (≈) | Verdict |
|---|---|---|---|
| Purple/indigo gradients, Inter, identical rounded cards, pulsing badges, glassmorphism | visual | 12+ | The loudest complaint by far |
| **Too much prose: the UI explains itself and narrates what is already visible** | copy | ~9 | **Repeated.** The main copy complaint |
| Hype or marketing voice ("Supercharge", "Build the future of…") | copy | ~8 | Repeated, mostly about landing pages |
| Emoji in headings or used as icons | copy/visual | ~8 | Repeated and vivid, though one Reddit-weighted tally rates it low in volume |
| **A filler subtitle or subheading under every heading** | copy | ~5 | **Repeated** (moderate) |
| Eyebrow or kicker labels; fake telemetry ("SYSTEM READY", "active") | copy/visual | ~6 | Repeated |
| Build-context leakage ("Built with…", "100% client-side…") | copy | ~4 | Repeated |
| The same information shown twice on one screen | copy/layout | 2 | Thin |
| **Helper text that restates the label** | copy | 2 | Thin in complaints, strong in the norms |
| "Welcome / This page…" throat-clearing intros | copy | 1–2 | Near one-off in the AI context. Krug's "happy talk" is the older lineage |
| Tooltip that repeats the button label | copy | 0 | Not found in community sources. Norms only (Primer, Microsoft, NN/g) |
| Multi-paragraph empty states | copy | 0 | Not found. The complaint people actually make is the opposite: empty states missing or boilerplate |

**How to read the table:** people name *volume* (too much prose, a subtitle under everything, the UI narrating itself) and *voice* (hype, emoji, leakage). They seldom name the finer redundancy tells: the card description that restates its title, the helper text that echoes its label, the tooltip that echoes its button. The design-system norms in section 2 codify those well. Argue against them from the norms, not from popular sentiment.

### Key sources

The quotes are kept under 15 words.

- **"LLM UI smells and how to avoid them"** (birep gist; HN 50783703, about 1,100 points). Smell 7 is performative copy and redundant helper text that repeats the control beside it. Other smells: eyebrows, fake telemetry, emoji headings, context leakage. https://gist.github.com/birep/bb865b2799d3f86d55fde62d7911afbb · https://news.ycombinator.com/item?id=50783703
  - Comment by Skyfall106: "Half my cleanup after Claude does a UI is deleting little subheadings".
  - Comment by kaydub: "the excess prose/text... it's extreme and it's terrible."
  - lxe and lacoolj both say the copy, not the visuals, is the tell.
- **"Tells of a Slop UI"** (HN 49867038): filler subtitles under headings, emoji in headings, landing-page language on functional screens. https://godobject.dev/blog/10-tells-of-slop
  - nswizzle31: "sections and sections of header + subheader + bullet list".
  - VCFundedGenYer: "the prose is what kills me."
- **deeflect, "Why AI agents keep designing interfaces for themselves"** (HackerNoon). It names the cause: "overexplaining text is context flowing into interface". The agent's own reasoning about why a section exists ends up rendered on screen. https://hackernoon.com/why-ai-agents-keep-designing-interfaces-for-themselves-instead-of-humans
- **NN/g, "Vague prototyping"** (reviewing Lovable and Bolt output): the same information is displayed several times on one dashboard. https://www.nngroup.com/articles/vague-prototyping/
- **unslop-ui skill.** This is the closest match to our list:
  - U3, "subtitle reflex": keep a subtitle only when it states a fact the heading or screen doesn't already show.
  - U4, "botsplaining": text that narrates what the element visibly does.
  - U7: helper text that restates its label.
  - U13: "Hover for details" instructions.
  https://www.skillsdirectory.com/skills/felipebasurto-unslop-ui
- **OpenAI frontend prompt guide**: "You do not use visible, in-app text to describe the application's features." https://developers.openai.com/api/docs/guides/frontend-prompt
- **Anthropic `frontend-design` skill**: flags typographic labels above content and appended "→", and says copy can make a page feel as templated as its design. https://raw.githubusercontent.com/anthropics/skills/main/skills/frontend-design/SKILL.md
- **Vercel Web Interface Guidelines** (from Rauno Freiberg's line of work): inline help first, "tooltips as a last resort". https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/README.md
- **Others:**
  - Laith0003 anti-slop ban list: throat-clearing intros, emoji headings. https://github.com/Laith0003/ux-skill/wiki/Anti-AI-slop-ban-list
  - Utsubo "12 signals": stock openers, emoji bullets. https://www.utsubo.com/blog/built-with-ai-trust-signals-2026
  - Kosta Canatselis, "Spot the slop": empty states *missing*. https://world.hey.com/kostac/spot-the-slop-a-ui-designer-s-guide-to-fixing-ai-defaults-4c448c9c
- **Emil Kowalski / Rauno:** no write-up on AI *copy* was found. Their published material is about motion and interaction.
- **impeccable (upstream README):** the tells it names are visual. Copy is handled through `clarify` and `distill`.

### What the repo's own skills already say

- `.agents/skills/impeccable/reference/clarify.md:14,65`: covers "redundant headings, intros, helper text, and confirmations", and says helper text "answers an implicit question instead of restating the control".
- `.agents/skills/impeccable/reference/distill.md:48,78`: "If it's said elsewhere, don't repeat it here"; "No headers restating intros".
- `.agents/skills/penguin-harness-dev/reference/ai-slop.md`: six rules. Rule 4 is "Subtract first… a sentence". Rule 5 is "Specific beats punchy". **It has no rule for descriptions, hints, info popovers or tooltips.** Its scanner `ai-slop/scan.mjs` has 35 tells, of which the copy ones are 13, 14 and 15 (highlighted keywords, AI voice, emoji). Tell 10, "kicker above every heading", is the only redundancy check. **No tell catches a description that restates its title.**
- `packages/kit/DESIGN.md` §Voice (lines 189–194): verbs, sentence case, errors, and zh punctuation. **Nothing on when a description or hint may exist.**
- `penguin-harness-writing/reference/profile-landing.md:13`: says "a subtitle is one sentence". That caps the length of a subtitle but never asks whether one is needed.

**The gap:** every rule we have caps *length* or bans *voice*. None of them makes text justify its *existence*.

---

## 2. Established norms

Status: ✔ = the primary page was fetched and the rule verified. ~ = partly verified (snippet or secondary source).

| Source | Rule (paraphrase) | Short quote | Link | ✔ |
|---|---|---|---|---|
| NN/g, Tooltip guidelines | No tooltip that repeats the visible label | "Tooltips with obvious or redundant text are not beneficial to users." | https://www.nngroup.com/articles/tooltip-guidelines/ | ✔ |
| NN/g, Placeholders | A placeholder is not a label; hints go outside the field | "placeholders in form fields often hurt usability" | https://www.nngroup.com/articles/form-design-placeholders/ | ✔ |
| NN/g, Be succinct | Cut roughly half the text | "write 50% less text and not just 25% less" | https://www.nngroup.com/articles/be-succinct-writing-for-the-web/ | ✔ |
| NN/g, How users read | Users scan; the concise version scored 58% better | "People rarely read Web pages word by word." | https://www.nngroup.com/articles/how-users-read-on-the-web/ | ✔ |
| NN/g, Empty states | Short status line, what belongs here, one direct action | (example copy: "Star your favorites to list them here") | https://www.nngroup.com/articles/empty-state-interface-design/ | ✔ |
| GOV.UK Service Manual, Writing for UIs | Add help text only when research shows a need; needing to explain the UI means the UI is wrong; don't label the obvious | "only add help text if user research shows that you need it" | https://www.gov.uk/service-manual/design/writing-for-user-interfaces | ✔ |
| GOV.UK Design System, Text input | A hint is a single short sentence | "Keep hint text to a single short sentence" | https://design-system.service.gov.uk/components/text-input/ | ✔ |
| GOV.UK A–Z style guide | A summary must not repeat the title | "not repeat the title or body text" | https://guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/style-guides/a-to-z-style-guide/ | ✔ |
| DWP Design System, Hint text | Hint only for a clear user need, and only after the question itself is improved | "Only add it when there is a clear user need" | https://design-system.dwp.gov.uk/guidance/hint-text/ | ✔ |
| GitHub Primer, Tooltip | Never duplicate the trigger's text. A tooltip becomes the aria-label, so use it only on elements without text | "Don't set Tooltips that duplicate the trigger element content" | https://primer.style/product/components/tooltip/guidelines/ | ✔ |
| GitHub Primer, Forms | The caption must not repeat the label; when unsure, remove it | "If the caption feels redundant, try removing it." | https://primer.style/product/ui-patterns/forms/ | ✔ |
| GitHub Primer, Content | Remove unnecessary words; avoid emoji in UI | "Be brief, remove unnecessary words" | https://primer.style/product/getting-started/foundations/content/ | ✔ |
| IBM Carbon, Form | Helper text is for pertinent information such as format | "explain the correct data format" | https://carbondesignsystem.com/components/form/usage/ | ✔ |
| IBM Carbon, Tooltip | Don't add a tooltip where the component already has one | "there's no need to include them again" | https://carbondesignsystem.com/components/tooltip/usage/ | ✔ |
| IBM Carbon, Empty states | Minimal words, one main action | "More content doesn't necessarily mean it's a better solution." | https://carbondesignsystem.com/patterns/empty-states-pattern/ | ✔ |
| Apple HIG, Writing | Use fewer words; drop needless possessives ("Favorites", not "Your Favorites") | "If you can use fewer words, do so." | https://developer.apple.com/design/human-interface-guidelines/writing | ✔ |
| Atlassian, Empty state | One or two sentences; don't repeat the title | "Avoid repeating content from the title." | https://atlassian.design/foundations/content/designing-messages/empty-state | ✔ |
| Microsoft WinUI, Tooltips | No tooltip showing text that is already visible | "Don't use a tooltip to display text already visible in the UI." | https://learn.microsoft.com/en-us/windows/apps/design/controls/tooltips | ✔ |
| Microsoft Writing Style Guide | Fewer words | "Prune every excess word." | https://learn.microsoft.com/en-us/style-guide/top-10-tips-style-voice | ✔ |
| Google developer style guide, Headings | Headings unique; don't repeat the page title | (headings and titles should be unique) | https://developers.google.com/style/headings | ✔ |
| Shopify Polaris, Help text | Help text is succinct and doesn't repeat the label | "should be succinct and easy to read" | https://unpkg.com/@shopify/polaris@4.7.3/docs/components/TextField/README.md | ~ |
| Material Design, Tooltips / supporting text | Don't restate visible UI text | (page did not render) | https://m3.material.io/components/text-fields/guidelines | ~ |
| Refactoring UI | Make the data self-describing ("12 left in stock"); labels are a last resort | "You might not need a label at all." | https://www.refactoringui.com/previews/labels-are-a-last-resort | ✔ |
| Krug, *Don't Make Me Think* ch. 5 | Omit needless words: happy talk must die, instructions must die | (via Atwood) "Happy talk must die" | https://blog.codinghorror.com/happy-talk-must-die/ | ~ |
| Strunk, *Elements of Style* | Omit needless words | "Vigorous writing is concise." | https://www.gutenberg.org/files/37134/37134-h/37134-h.htm | ✔ |
| WCAG 2.2, SC 3.3.2 | Instructions are needed for input constraints, but too many is harmful too | "Too much information or instruction can be just as harmful as too little." | https://www.w3.org/WAI/WCAG22/Understanding/labels-or-instructions.html | ✔ |
| WCAG 2.2, SC 2.4.6 | Descriptive does not mean long | "A word, or even a single character, may suffice" | https://www.w3.org/WAI/WCAG22/Understanding/headings-and-labels.html | ✔ |
| ARIA APG, Tooltip | A tooltip is a *description* (aria-describedby), separate from the accessible name. A tooltip equal to the name is announced twice | "references the tooltip element with aria-describedby" | https://www.w3.org/WAI/ARIA/apg/patterns/tooltip/ | ✔ |
| Vercel Web Interface Guidelines | Inline help first, tooltips last | "use tooltips as a last resort" | https://raw.githubusercontent.com/vercel-labs/web-interface-guidelines/main/README.md | ✔ |

### What the norms say about accessibility

- A visible format constraint (WCAG 3.3.2) must be visible text, linked with `aria-describedby`. It must not hide in a tooltip.
- Background that most users don't need can sit behind a disclosure, because that is still reachable by keyboard.
- An icon-only control needs an accessible name. Its tooltip may equal that name, because there is no visible text for the tooltip to repeat. This is the one legitimate "tooltip = aria-label" case.
- A truncated label may carry its full text as a `title`. `packages/kit/DESIGN.md:131` already requires this.

---

## 3. Proposed rules (paste-ready for DESIGN.md §Voice and the content guide)

> **The test for every line of secondary text** (subtitle, description, hint, info, tooltip, empty-state body):
> *Delete it. If the reader loses a fact they need to act and cannot get it from the title, label, value or control, put it back. Otherwise leave it deleted.*
> **每一行次要文字**（副标题、描述、提示、说明、tooltip、空状态正文）都先删掉。删掉后，如果读者失去了一条行动所需、又无法从标题、标签、数值或控件本身得到的信息，再放回来；否则就别放回来。

**R1. A description is never a definition of its title.** A card, section, panel, page or dialog description is allowed only if it carries something the title and content don't: scope (time range, filter), state, a consequence, or a decision the reader has to make.
- Don't: **Machines** / "Where sessions run." · **机器** / 「会话在哪里运行。」
- Do: **Machines**, with no description. Or **Machines** / "2 offline" (state). · **机器** / 「2 台离线」
- Do: **Model usage** / "This week, all sessions." (scope) · **模型用量** / 「本周，所有会话。」

**R2. No page subtitle unless it carries state or a decision.** A page title is not followed by a sentence saying what the page is for. "This page shows…", "Manage your…", "Every X, by Y" and "Here you can…" are banned as the first words of a subtitle.
- Don't: **Settings** / "Manage your profile, how the app looks and how agents behave." · **设置** / 「管理你的个人资料、应用外观以及智能体的行为。」
- Do: **System check** / "2 of 5 need you before agents can use this Mac." (state plus a decision) · **系统检查** / 「5 项中有 2 项需要你处理，智能体才能使用这台 Mac。」

**R3. Field helper text is for constraints and consequences only.** Use it for format, range, units, defaults when left empty, irreversibility, and who sees the value. It never restates or paraphrases the label.
- Don't: **Context token threshold** / "Context threshold that triggers compaction" · **上下文 Token 阈值** / 「触发压缩的上下文阈值」
- Do: **Agent id** / "2–64 chars, lowercase letter first; can't be changed later" · **Agent id** / 「2–64 位，小写字母开头；创建后不可修改」
- Do: **Display name** / "Leave empty to use the id" · **显示名称** / 「留空则使用 id」

**R4. A setting's info popover answers a question the control raises, or it doesn't exist.** "Light or dark look of the app" under **Mode** with a Light/Dark/System control raises no question, so drop it. "Display currency; storage is always USD" answers "does this convert my data?", so keep it.
- Don't: **Font size** ⓘ "Overall interface font size." · **字号** ⓘ「界面整体字号。」
- Do: **Currency** ⓘ "Display only; amounts are stored in USD." · **币种** ⓘ「只影响显示；金额始终按美元存储。」

**R5. A tooltip never repeats visible text.** A tooltip exists only on an icon-only control (and then it equals the accessible name), on a truncated label (full text), or to add a shortcut or a disabled reason.
- Don't: a button labelled "Upload image" with tooltip "Attach images to this message" · 「上传图片」配 tooltip「为本条消息附加图片」
- Do: icon-only ⊕ with tooltip "Upload image ⌘U" · 图标按钮 tooltip「上传图片 ⌘U」
- Do: a disabled "Send" with tooltip "Model has no API key" · 禁用的「发送」tooltip「该模型没有 API key」

**R6. Empty states: one line, plus an action.** The title says what is missing, the optional body says the one thing to do, and a button does it. Explain the *concept* on the docs page, not in the empty state.
- Don't: "A workbench is a page an agent hosts beside the chat… to keep one off, turn off 'Show in the App Center'…" · 「Workbench 是由 Agent 托管、嵌在对话旁的页面……」
- Do: **No apps yet** [Build an app] · **还没有应用** [构建应用]

**R7. An error or not-found body never restates its title.** It says only the cause the title left out, or what to do.
- Don't: **This conversation does not exist or was deleted** / "The conversation this link points to is gone, or you do not have access to it." · **会话不存在或已被删除** / 「这个链接指向的会话已经不在了，或者你没有访问它的权限。」
- Do: **Conversation not found** / "It was deleted, or you no longer have access." [Back to sessions] · **找不到这个会话** / 「它已被删除，或你不再有访问权限。」[返回会话列表]

**R8. Mechanism belongs in docs, not in the UI.** Storage paths, protocol details, how a test works, and what calls what go in a "Learn more" link. A disclosure is the last resort, not the default container for whatever an agent wanted to say. Anything over two sentences is a docs page.
- Don't: a 660-character proxy explanation in an ⓘ popover (DNS, TCP, TLS, why the test sits below Save). · 一段 660 字符的代理说明
- Do: "Applies at once, no restart. Loopback is always direct. [How the test works]" · 「保存即生效，无需重启；回环地址始终直连。[测速原理]」

**R9. Say it once per screen.** A fact that appears in the title, a badge, a column header or a neighbouring control is not repeated in prose, and a description doesn't list the items that are visible right below it.
- Don't: **Blocks** / "Whole screens composed from the kit: settings, checks, reviews, file browsers, dashboards and sign-in…" placed above a grid of exactly those. · 「用组件库拼好的完整界面：设置、检查、清理确认……」
- Do: **Blocks** / "Copy a whole screen into your app." · 「把整个界面复制到你的应用里。」

**R10. A switch's description describes the consequence, not the state.** The switch already shows on or off.
- Don't: **Read files in the project** [on] / "Always allowed." · 「始终允许。」
- Do: **Install dependencies** [off] / "Asks every time when off." · 「关闭时每次都会询问。」

**R11. Labels carry the meaning, so the description doesn't have to.** If a description is needed to explain a title, rename the title first (Refactoring UI, GOV.UK).
- Don't: **Permissions** / "What agents may do without asking." · **权限** / 「Agent 不用问就能做的事。」
- Do: **Allowed without asking**, with no description. · **无需询问即可执行**

**R12. Demos are product copy too.** Kit examples and blocks follow R1–R11. Placeholder copy ported from upstream ("Manage your account preferences and options. Customize your experience…") is replaced or deleted. Agents copy demos.

---

## 4. Findings: original PenguinHarness Web App

### Where the copy lives

UI strings are in `packages/web/src/lib/strings-en.ts` (en, 6,819 lines) and `packages/web/src/lib/strings.ts` (zh, 7,076 lines). The components that render them are in `library/*/src/web/**` (not in `packages/web`, which has almost no pages).

### Scale

| Measure | Count |
|---|---|
| UI strings (en, flattened) | 4,364 |
| Keys ending in Hint / Desc / Description / Help / Note / Intro / Body / Tip / Info / Subtitle / Lead | **398**: Hint 200, Body 76, Info 55, Empty 42, Desc 35, Note 22, Help 12, Intro 7, Tip 6, other 5 |
| Of those, the "desc-like" set (excluding Info and Empty): median length | 79 chars. 124 are over 100 chars; 27 are over 200 |
| Strings over 250 chars (excluding agent prompt payloads) | about 40. Example: `settings.proxyInfo` is 662 chars, `messaging.trouble*` runs 300–830 |
| `info={…}` call sites (an ⓘ popover on a row or section) | 101 |
| `<InfoPopover>` | 100 |
| `<HelpFold>` (a collapsible explanation) | 42 |
| `hint={…}` (visible helper text under a field) | 91 |
| `description={…}` | 51 |
| `text-xs/sm text-gray-500` paragraphs (secondary-text styling) | 103 |
| Label and description pairs whose description contains ≥50% of the label's content words (heuristic) | 103 of 219 pairs. 49 contain all of them. Many of these are legitimate confirm-dialog bodies; see §6 |

**Diagnosis.** The original PH does *not* have the classic shadcn pattern of a CardDescription under every card: there are 0 CardDescriptions in `packages/web` and `library`. Its empty states are mostly terse already: 42 `*Empty` strings, most around 5 words. Its problem is a different shape of the same habit. **Nearly every setting, section and dialog field ships an explanation, and the long ones were moved behind ⓘ and HelpFold rather than cut.** About 240 info, help and hint attachment points sit on a product of about 60 screens. The hidden text documents *mechanism*: storage paths such as `agent_state/memory/`, `exec_command`, DNS/TCP/TLS, and "why the test sits below Save". That is deeflect's "context flowing into interface", where the agent's implementation notes become UI. The code comments even say so. `vault-tab.tsx:140` says that what the vault is "is read once and then in the way", so it was folded, not removed.

### Representative examples (25)

The rule codes refer to section 3. "en" lines are in `strings-en.ts`; "zh" lines are in `strings.ts`.

| # | Render site | Key (en / zh line) | en | zh | Rule | Fix |
|---|---|---|---|---|---|---|
| 1 | `library/setting/src/web/appearance-section.tsx:256` | `settings.colorModeInfo` (968 / 1071) | **Mode** ⓘ "Light or dark look of the app." | 明暗 ⓘ「应用的明暗外观。」 | R4 | Delete |
| 2 | `appearance-section.tsx:273` | `settings.fontSizeInfo` (978 / 1081) | **Font size** ⓘ "Overall interface font size." | 字号 ⓘ「界面整体字号。」 | R4 | Delete |
| 3 | `general-section.tsx:83` | `settings.languageInfo` (638 / 750) | **Language** ⓘ "Interface language; can follow the browser." | 语言 ⓘ「界面语言，可跟随浏览器设置。」 | R4 | Delete. "Follow browser" is visible as an option |
| 4 | `account-section.tsx:16` | `settings.changePasswordInfo` (1016 / 1119) | **Change password** ⓘ "Change this account's sign-in password." | ⓘ「更改当前账号的登录密码。」 | R4, R5 | Delete |
| 5 | `appearance-section.tsx:294` | `settings.terminalThemeInfo` (973 / 1076) | **Terminal theme** ⓘ "Colors of the terminal panel; follows the app theme by default." | 「终端面板的配色，默认跟随应用主题。」 | R4 | Delete. "App" is the first visible option |
| 6 | `agent-settings-page.tsx:1047` | `agent.maxSessionTurnsHint` (2121 / 2244) | **Session turn threshold** ⓘ "Turn threshold that triggers compaction" | 会话轮数阈值 ⓘ「触发压缩的轮数阈值」 | R3, R11 | Rename the label to "Compact after N turns" and drop the info |
| 7 | `agent-settings-page.tsx:1036` | `agent.maxContextLengthHint` (2119 / 2242) | **Context token threshold** ⓘ "Context threshold that triggers compaction" | 「触发压缩的上下文阈值」 | R3, R11 | Same as #6 |
| 8 | `library/session/src/web/chat/chat-input.tsx:2727` | `chat.uploadImageDesc` (5133 / 5412) | **Upload image** · "Attach images to this message" | 上传图片 ·「为本条消息附加图片」 | R5 | Delete |
| 9 | `chat-input.tsx:2600` (tooltip) | `chat.goalModeDesc` (5148 / 5430) | **Goal mode**, with tooltip "Loop until the goal completes" | 「循环运行直至目标完成」 | borderline | Keep. It defines an unfamiliar mode. It is the counter-example to #8 |
| 10 | `library/session/src/web/chat/drop-zone.tsx:141` | `chat.dropFilesDesc` (5141 / 5424) | **Drop files to attach** / "Images and files are added to the message draft" | 松开以添加附件 /「图片与文件将添加到输入框」 | R1 | Delete the body |
| 11 | `library/session/src/web/schedules/schedule-panel.tsx:257` | `schedule.panelSubtitle` (3129 / 3348) | **Scheduled tasks** / "Ask the agent to run tasks, send reminders or monitor for updates on a schedule" | 定时任务 /「让智能体按计划替你执行任务、发送提醒或监控更新」 | R2 | Delete; the AI-create button below says the same |
| 12 | `packages/web/src/rescue/harness-history-overlay.tsx:298` | `harnessHistory.pageDesc` (1374 / 1486) | **Harness history** / "Every harness version this server committed through a hot update, newest first, and what each push changed…" | 「这台服务器通过热更新提交过的每个 harness 版本，最新在前……」 | R2, R9 | Delete ("newest first" is visible from the dates) |
| 13 | `library/plugin/src/web/plugins-page.tsx:1409` | `plugins.pageDesc` (3523 / 3706) | **Plugins** ⓘ "Every plugin, by category. Plugins of skills and/or a hook package ship with this build…" | 「所有插件按分类列出。只含技能和／或钩子包的插件随本次构建自带……」 | R2, R8 | Cut "Every plugin, by category". Move the distinction to a server-module badge or tag |
| 14 | `library/workbench/src/web/app-center/app-center-page.tsx:561,614` | `appCenter.empty` (1260 / 1369) | **The App Center is empty** / "A workbench is a page an agent hosts beside the chat… turn off 'Show in the App Center' on its row…" | 「Workbench 是由 Agent 托管、嵌在对话旁的页面……」 | R6, R8 | "No apps yet" with a [Build an app] button |
| 15 | `library/session/src/web/chat/body/chat-body.tsx:196`, `main-chat-body.tsx:313` | `chat.sessionNotFound(Hint)` (4697 / 4904) | **This conversation does not exist or was deleted** / "The conversation this link points to is gone, or you do not have access to it." | 「会话不存在或已被删除」/「这个链接指向的会话已经不在了……」 | R7 | Shorten the title; keep only the access cause |
| 16 | `library/organization/src/web/company/org-layout.tsx:209` | `company.orgGoneBody` (5869 / 6131) | "It may have been deleted, or you may no longer have access to the Project it belongs to." | 「它可能已被删除，或者你不再能访问它所属的 Project。」 | R7 | The same pattern as #15; make it one shared not-found string |
| 17 | `library/agent/src/web/agents/agents-page.tsx:856` | `agent.firstAgentDesc` (2054 / 2186) | **No agent of your own yet** / "Describe the agent you want and let AI create it — or set one up manually." | 「描述你想要的智能体，让 AI 帮你创建；也可以手动配置。」 | R6 | The two buttons already say this; delete the body |
| 18 | `library/workbench/src/web/app-center/app-center-page.tsx:707` | `appCenter.aiCreateDescription` (1346 / 1459) | **Create an app with AI** / "The agent you pick builds a workbench and puts it in the App Center." | 「选定的 Agent 会做一个 Workbench，并让它出现在应用中心。」 | R1 | Delete |
| 19 | `library/plugin/src/web/plugin-card.tsx:559` | `plugins.openAppHint` (3612 / 3783) | **Open**, with tooltip "Open in the App Center" | 打开 /「在应用中心打开」 | R5 (mild) | Acceptable, since it adds the destination. Better: label the button "Open in App Center" with no tooltip |
| 20 | `library/organization/src/web/company/channel-view.tsx:690` | `company.channels.emptyHint` (6545 / 6791) | Empty channel: "Only an @ reaches an employee: @employee delivers to its desk session, @all to every member…" | 「只有 @ 才会打扰员工：……」 | R6, R8 | "Messages without an @ don't reach anyone." Put the rest in docs |
| 21 | `library/workspace/src/web/workspace-panel.tsx:34`, `main-dock-panel.tsx:43` | `files.draftTemporary` (5708 / 5968) | "A temporary workspace is created with the first message. Choose a folder to browse its files." | 「临时工作区在发送第一条消息时才创建……」 | R6 | "No workspace yet" with a [Choose folder] button |
| 22 | `library/agent/src/web/agents/memory-tab.tsx:789` (HelpFold) | `memory.desc` (2885 / 3108) | "Long-term memory across Sessions (stored in agent_state/memory/): the agent saves what is worth keeping…" (380 chars) | 「跨 Session 的长期记忆（存于 agent_state/memory/）……」 | R8 | Keep one sentence ("Turning it off deletes nothing"); the rest goes to docs |
| 23 | `library/agent/src/web/agents/vault-tab.tsx:144` (HelpFold) | `vault.desc` (3000 / 3217) | "Environment variables owned by this agent (stored in agent_state/.vault.toml), injected into … (exec_command)…" (366 chars) | 「本 Agent 专属的环境变量（存于 agent_state/.vault.toml）……」 | R8 | Keep "Values never reach the model. Applies from the next task." |
| 24 | `library/setting/src/web/settings-dialog.tsx:206` | `settings.proxyInfo` (678 / 791) | 662-char ⓘ on DNS/TCP/TLS, the dispatcher, and why the test sits below Save | 同等长度中文 | R8 | Two clauses plus a [How the test works] link |
| 25 | `library/agent/src/web/agents/mcp-servers-section.tsx:258` | `agent.mcpDesc` (2172 / 2286) | **MCP servers** ⓘ "Connect external MCP Servers: their tools join this agent's toolset as mcp__<name>__<tool>. Changes in this block save immediately." | 「连接外部 MCP Server：……此区块的改动即时保存。」 | R1, R8 | Keep "Changes save immediately" (a consequence); cut the rest |

### Good examples to cite as the "do" pattern

These are already in PH:
- `agent.idHint` (2–64 chars, lowercase first, immutable).
- `company.timezoneHint` (IANA, "such as Asia/Shanghai").
- `auth.passwordHint` ("At least 8 characters").
- `project.deleteProjectDesc` ("removed recursively and cannot be recovered").
- `settings.currencyInfo` ("storage is always USD").
- `agent.timeoutMsHint` ("not a cap on the whole request").
- The `*Empty` family, for example `agent.apiKeysEmpty`: "No keys yet."

**Hints for constraints and consequences are where PH is already right.** Restating labels, describing pages and explaining mechanism are where it goes wrong.

---

## 5. Findings: new kit and kit-site (`packages/kit-site/src`)

### Scale

| Measure | Count |
|---|---|
| `CardDescription` occurrences (imports included) | 271 in kit-site; 4 in `packages/kit/src` (the component itself) |
| Files rendering a CardDescription | 29 examples, 41 charts, 6 blocks, and the home `cards/index.tsx` (11 cards) |
| `description` props or keys | 261 (many are block or chart metadata for the docs index, which is fine) |
| `DialogDescription`/`SheetDescription`/`AlertDialogDescription` | 90 |
| `EmptyState`/`<Empty` | 99 |
| Home cards | **11 of 12 have a CardDescription**. Only "Workspace" has none |
| Charts | 41 of 41 have one. **31 share the same description**, "Sessions run in the last 6 months", while the CardTitle is the chart *type* ("Area Chart") |

### Home cards (`cards/content.ts`, en/zh)

| Line (en / zh) | Title | Description | Verdict |
|---|---|---|---|
| 7–8 / 125–126 | Sessions | "What your agents are working on." / 「Agent 们正在做的事。」 | **R1: delete** (definition of the title) |
| 48–49 / 166–167 | Machines | "Where sessions run." / 「会话在哪里运行。」 | **R1: delete** |
| 57–58 / 175–176 | Permissions | "What agents may do without asking." / 「Agent 不用问就能做的事。」 | **R11:** retitle to "Allowed without asking" and drop it |
| 95–96 / 213–214 | New agent | "A preset for sessions you start often." / 「把常用的会话设置存成预设。」 | **R1: delete**, or retitle to "New preset" |
| 37–38 / 155–156 | New session | "Describe the task. The agent asks before it writes outside the project." | First sentence: **R3, delete** (it is the textarea's placeholder job). Second: keep (a consequence) |
| 60 / 178 | Read files in the project [on] | "Always allowed." / 「始终允许。」 | **R10: delete** (the switch state) |
| 84–85 / 202–203 | Changes | "Waiting for your review." / 「等你审查。」 | Borderline state. Prefer the title "Changes to review" |
| 19–20 / 137–138 | Run a shell command? | "The agent wants to run this in penguin-harness." | Keep (adds where) |
| 27–28 / 145–146 | Model usage | "This week, all sessions." | Keep (scope) |
| 77–78 / 195–196 | Sessions this week | "Runs started per day" | Keep (unit). It could also move to the axis |
| 106–107 / 224–225 | Spend by project | "This month, by agent." | **Contradiction:** the title says by project, the description says by agent. Fix one of them |

So 4 delete, 2 rewrite, 1 contradiction, and 4 keep. The fix is not "no descriptions"; it is that **a description must hold scope, state, unit or consequence**.

### Blocks

- `blocks/settings-page.tsx:50/95`, `lead`: "Manage your profile, how the app looks and how agents behave." / 「管理你的个人资料、应用外观以及智能体的行为。」 This is **R2**: the classic "Manage your…" page subtitle listing the nav. Delete it.
- `settings-page.tsx:61–64/106–109`, section `leads`:
  - "How the app looks on this device." (Appearance)
  - "When the app should get your attention." (Notifications)

  Both are **R1** definitions. Keep only "on this device" if storage is per device, for example as "Saved on this device".
- `settings-page.tsx:77/122`, `approvalsHint`: "What an agent may do without asking you first." It restates the "Approvals" label (**R3**).
- `settings-page.tsx:73/118`, `densityHint`: "Fit more sessions and messages on a screen." Mild **R4**. Compact is self-evident.
- Good: `nameHint` (who sees it), `emailHint` ("Never shown to others"), `modelHint` ("A session can switch later"), `resetHint` ("Sessions and files are kept"), `settings-dialog.tsx` `crashHint` and `folderHint` (consequences).
- `blocks/settings-dialog.tsx:70/103`, `description`: "Change how PenguinHarness looks and runs agents." It is `sr-only`, so this is acceptable for the dialog's accessible description. Better still: drop it and let the title name the dialog.
- `blocks/dashboard.tsx:110/152`, `filtersLead`: "Narrow the usage to the work you care about." / 「只看你关心的那部分用量。」 **R1/R2**: a filter sheet doesn't need a sentence saying it filters. Delete.
- `dashboard.tsx:131/173`, `recentLead`: "The sessions that used the most this period". This is fine; it tells the sort order the title "Recent sessions" hides. Better: retitle to "Top sessions" and delete. `dailyLead` and `byModelLead` are fine (scope and units).
- `blocks/login.tsx:32–33`: "Welcome back" / "Sign in to reach your sessions and machines." This is happy talk (Krug). It is a demo, but agents copy demos. Title "Sign in", no lead.
- `blocks/sub-page-bar.tsx:44/58`, `lead`: "Tools and skills your agents can use in every session." **R1.** It also hard-codes the definition of "plugin" into every header.
- `blocks/cleanup-review.tsx:37/68`: "Check what to delete. Nothing is removed until you confirm." Keep the second sentence (a consequence). The first restates the checkboxes.
- `blocks/system-check.tsx:58/81` is the exemplary subtitle: "2 of 5 need you before agents can use this Mac." It carries state plus a decision.
- Empty states in blocks are already one line plus an action (`session-list.tsx:131,133`, `filter-sidebar.tsx:79`). Keep them.

### Site pages

- `pages/blocks.tsx:27/44`, lead: "Whole screens composed from the kit: settings, checks, reviews, file browsers, dashboards and sign-in. Open one, read its source, copy it into your app." This is **R9**: it lists the grid that sits below it. Cut to one clause.
- `pages/charts.tsx:76/86` and `pages/colors.tsx:20/29` leads give *how* (Recharts, copy formats). They are borderline acceptable on a marketing-style index, but the same treatment as blocks applies.
- `site/strings.ts` (site chrome) is clean.

### Demos (`src/examples`, 722 files)

- Upstream shadcn placeholder copy is still present. It is the clearest LLM-template text in the repo:
  - `examples/tabs-demo.tsx:29–30, 43–44, 57–58, 71–72`: "Manage your account preferences and options. Customize your experience to fit your needs." and so on. Four two-sentence descriptions that restate their tab names.
  - `examples/card-demo.tsx:20` and `card-spacing.tsx:74`: "Enter your email below to login to your account".
  - `examples/accordion-card.tsx:42`: "Common questions about your account, plans, payments and cancellations."
  - `examples/input-group-in-card.tsx`: "This is a card with an input group."
  - `examples/chart-demo.tsx:87`: "Showing total visitors for the last 3 months".
- 41 chart files: the CardTitle is "Area Chart", "Pie Chart - Label" and so on, and the CardDescription is the real title. The type is already in the docs page heading, so the hierarchy is inverted. Title the chart by its data ("Sessions per month") and use the description only for scope ("Last 6 months").
- PH-native demos such as `message-scroller-*` ("Choose where a saved transcript opens.", "Drive the transcript from outside.") are docs-for-a-feature descriptions. They are fine inside a docs demo, since they label what the demo shows, but they are not a pattern for product UI.

---

## 6. Enforcement

### A. Static checks (feasible; add them to `ai-slop/scan.mjs` as tells 36–41, or as a kit test)

These work on string tables (`strings-en.ts`/`strings.ts`, kit-site `content.ts`, the per-block `en`/`zh` objects) and on JSX pairs (`<CardTitle>…</CardTitle><CardDescription>…`).

1. **36 echo-description.** For each pair (title/label, description/hint/info/tooltip), found by sibling-key convention (`foo` with `fooHint|fooDesc|fooInfo|fooDescription`) or by adjacent JSX:
   - en: lemmatised content words of the label, minus stopwords. Flag if ≥ 80% of them reappear in the description **and** the description has no digit, no code span, no "not / never / can't / only / leave empty / cannot be" (the constraint and consequence markers).
   - zh: character bigrams. Flag at ≥ 70% of the label's bigrams, with the same marker escape (「不」「无法」「留空」「仅」「只」「始终」 or a digit).
   - The first prototype run on PH (no markers): 49 full-overlap pairs out of 219. Most were confirm-dialog bodies ("Uninstall X" → "Uninstall X from Y? … will be deleted"). Exempt `*Body`/`*Confirm*` keys, which the marker rule catches anyway (deleted, cannot). That leaves #6 and #7 (the compaction thresholds) and `chat.steerMode*Hint`.
2. **37 tooltip echo.** In JSX, flag `tooltip`/`title`/`<TooltipContent>` text that equals (after normalising case and punctuation) the element's visible text child, or is ≥ 80% contained in it. Exempt when there is no visible text (icon-only: tooltip = aria-label is correct) or when the visible text is truncated (DESIGN.md:131 requires the `title`). Also flag `aria-label` equal to the visible text; it is redundant, not harmful, but noise.
3. **38 self-describing opener.** Regex on description, lead and hint strings:
   - en: `^(This (page|section|panel|tab|card|list|view|dialog)|Here (you can|'s|are)|Use this|Manage your|View (and manage )?your|Every \w+, by)`.
   - zh: `^(此|本|这个)(页面?|区块|面板|标签页|卡片|列表)|^在这里|^管理你的|^这里(可以|列出)`.
4. **39 length budget by slot.** These are warnings, not errors:
   - Subtitle or lead: ≤ 1 sentence, ≤ 90 chars en / 45 zh.
   - Field hint: ≤ 1 sentence, ≤ 80 / 40.
   - Info popover: ≤ 2 sentences, ≤ 160 / 80.
   - Empty-state body: ≤ 1 sentence.
   - Anything longer needs a `// copy-budget: <reason>` comment, or must move to docs.

   On PH today: about 66 strings are over 250 chars, and `settings.proxyInfo` is 662.
5. **40 description density.** A per-file ratio. If more than ~60% of `Card`/section/`PrefRow` instances carry a description, `info` or `hint`, warn "description on every X", so a reviewer decides. Today's results: kit-site home is 11/12; PH `setting/` has 9 InfoPopovers in a handful of files, and nearly every PrefRow carries one.
6. **41 duplicate description.** The same description string on ≥ 3 sibling cards ("Sessions run in the last 6 months" ×31 in charts). The same not-found body under different keys (`chat.sessionNotFoundHint` versus `company.orgGoneBody`) should become one shared string.
7. **Banned words and patterns**, already partly in tell 14: "seamlessly", "effortlessly", "Here's", "Welcome back" in product (not marketing) surfaces, and emoji in any title or label (tell 15).

The existing pragma `deslop-ignore-next-line 36` handles deliberate exceptions. Run the check on `packages/web/src/lib/strings*.ts`, `library/*/src/web`, and `packages/kit-site/src/{blocks,cards,pages,examples}`. Make it CI-blocking for 37 and 38 (near-zero false positives) and warning-only for 36, 39, 40 and 41.

### B. Review-loop rubric item (add to the impeccable or `ai-slop.md` review checklist and to DESIGN.md "Things that are wrong here")

> **Secondary text earns its place.** For every subtitle, description, hint, info popover, tooltip and empty-state body on the screen, the reviewer covers it and asks: *what fact did I just lose that I need to act, and that the title, label, value or control does not already give me?*
> - "Nothing": **fail**. Delete it.
> - A definition of the title: **fail**. Delete it, or rename the title.
> - Scope, state, unit, constraint, consequence or a decision: **pass**. Check it is one sentence.
> - Mechanism or how it works: **fail** in the UI. It moves to docs with a link.
>
> Score: count the secondary-text lines on the screen and the number that pass. Below 80% blocks the change.
>
> **次要文字要有存在的理由。** 屏幕上的每一行副标题、描述、提示、ⓘ、tooltip、空状态正文，评审时都遮住它问一句：我刚失去了哪条行动所需、而标题、标签、数值、控件本身给不了的信息？答案是「没有」或「只是在解释标题」就删；是范围、状态、单位、约束、后果或待做的决定，就保留，并确认只有一句；是「原理」就挪到文档。

### C. Process

- Add R1–R12 to `packages/kit/DESIGN.md` §Voice. Copy the do/don't rows from section 3, and add one line to "Things that are wrong here": "A description under every card; a hint that restates its label; a tooltip that repeats visible text; a page subtitle that says what the page is."
- Add a matching section to `.agents/skills/penguin-harness-dev/reference/ai-slop.md` under "What this repo already decided". It currently caps voice but never asks whether text should exist.
- When an agent writes UI, its prompt should say: "Write the title, label and action. Add a description only if you can name which of scope/state/unit/constraint/consequence/decision it carries." This addresses the cause deeflect identifies, where the agent's own reasoning leaks into the interface.
- Clean the upstream shadcn placeholder copy out of `kit-site/src/examples` (R12). Agents sample from demos more than from rules.
