# Penguin Kit content guideline: benchmark research

Research date: 2026-12-09. Every source marked "verified" was fetched on that date (pages, repo files, PDFs or locale files). Sources I could not render are marked "unverified" and are not used as primary benchmarks.

Raw material from this research:
- `/private/tmp/claude-501/s/941158894265/scratchpad/dl/`: the Apple HIG JSON, the Microsoft zh-CN style guide PDF and its text, the Semi Design guideline source, and the AutoCorrect README.
- `/private/tmp/claude-501/s/941158894265/scratchpad/terms-oss/`: flattened en/zh locale TSVs for LobeHub, Dify, Roo Code, Open WebUI and VS Code.
- `/private/tmp/claude-501/s/941158894265/scratchpad/terms-docs/`: zh doc pages for Claude, ChatGPT, Cursor, Trae, Kimi, Lingma, Qoder and CodeBuddy.

---

## 1. Comparison table

Coverage codes, against our topic list (voice, capitalization, buttons, errors, empty states, confirmations, numbers, dates, units, truncation, inclusive language, AI copy): **H** = most topics, **M** = about half, **L** = a few.

### 1a. English content guides

| Source | URL / freshness | Coverage | Depth (rules + do/don't) | Fit for a dev/agent tool | Mechanically applicable | License |
|---|---|---|---|---|---|---|
| **Google developer documentation style guide** | developers.google.com/style. "Last updated 2026-10-09". Verified | H for mechanics: UI elements, capitalization, numbers, dates, units, inclusive language, word list. Thin on product UI patterns such as empty states | Deep. Rule plus example on every page; large word list | High: written for developer products | **High.** Atomic rules, and a maintained Vale package exists (vale-cli/Google, MIT, pushed 2026-11-23) | **CC BY 4.0**, so we can adapt text with attribution |
| **Microsoft Writing Style Guide** | learn.microsoft.com/style-guide. updated_at 2026-10-15. Verified | H: UI text, numbers, bias-free communication, global communication, A–Z word list | Deep. Many examples | High (dev and IT) | High. Vale package vale-cli/Microsoft (MIT) | © Microsoft, all rights reserved. Reference only; do not copy text |
| **GitHub Primer, Content foundations** | primer.style/product/getting-started/foundations/content (live; no page date). Source repo primer/design (MIT, last push Jul 2025) | M–H: voice, top-10 rules, buttons and labels, errors, dates and time (RelativeTime), forms, links, punctuation, UI references, subject. Separate pages for empty states, degraded experiences and notification messaging | Good. Do/Don't on most rules | **Highest product fit**: a developer tool in the same component idiom as shadcn | High. Short rules such as "sentence case, no end punctuation on buttons, imperative verb" | Site text not explicitly licensed. Repo is MIT, but the live site's content repo is unclear, so treat as reference |
| Apple HIG, Writing | developer.apple.com/design/human-interface-guidelines/writing. Change log: 2025-12-16. Verified via JSON | M: voice, empty states, errors, placeholders, buttons, accessibility | Medium. Prose with examples, no do/don't grid | Medium (consumer flavour) | Medium | © Apple. Reference only |
| Atlassian content design | atlassian.design/foundations/content (© 2026; no page date). Verified | M: voice and tone, style/grammar/punctuation, inclusive language, date and time, designing messages (success, error, warning) | Good, with examples | High (Jira and Bitbucket are dev-adjacent) | Medium | © Atlassian. Reference |
| GOV.UK style guide and content design | guidance.publishing.service.gov.uk/writing-to-gov-uk-standards/style-guides/a-to-z-style-guide (moved from gov.uk/guidance). Entries dated up to 2025-09-06. Verified. Also design-system.service.gov.uk/patterns | H for plain English, numbers, dates and times. Error-message patterns are in the Design System | Deep and evidence-based | Medium: citizen services, not dev tools | **High.** Very atomic A–Z entries | **Open Government Licence**, so adaptable |
| Mailchimp Content Style Guide | styleguide.mailchimp.com. © 2023, not updated since. Verified | H for voice and tone, grammar and mechanics, accessibility, translation, word list | Deep | Low–medium (marketing SaaS) | Medium | **CC BY-NC 4.0**. The non-commercial clause is a risk for a product kit |
| Material 3, content design | m3.material.io/foundations/content-design (JS-rendered; pages respond 200, text not extractable) | M by reputation: style guide, UX writing best practices, alt text, global writing | Unverified | Medium | Unverified | © Google. Reference |
| Carbon content + Carbon for AI | carbondesignsystem.com/guidelines/content (updated 2026-09-30); carbon-for-ai (updated 2026-08-12). Verified | Content pages mostly **defer to the IBM Style Guide**. Carbon for AI covers the AI label and the explainability popover, but **no wording guidance** | Shallow for copy | Medium | Low | © IBM |
| **Shopify Polaris content** | The old polaris.shopify.com/content/* and polaris-react URLs now **301 to shopify.dev/docs/api/polaris** (web-components API). The content guidelines are gone. What remains is a short "App design: content" page (shopify.dev/docs/apps/design/content) | L | Shallow | Low | Low | — |
| Vercel Web Interface Guidelines | vercel.com/design/guidelines (no date; feedback repo vercel-labs/web-interface-guidelines; offers an AGENTS.md download) | L–M: active voice, numerals, units with nbsp, ellipsis character, curly quotes, locale-aware formatting, specific labels ("Save API Key" not "Continue") | Short rules | High | **High**: written as checkable rules, with an AGENTS.md | No license stated. **Conflict:** it uses **Title Case for headings and buttons**, which contradicts our sentence case |
| Intuit Content Design | contentdesign.intuit.com: **403** to automated fetch | Unverified | — | — | — | — |
| Stripe | No public UI copy guide found | — | — | — | — | — |

### 1b. AI and agent copy

| Source | URL / freshness | Coverage | Depth | Fit | Mechanically applicable | License |
|---|---|---|---|---|---|---|
| **AWS Cloudscape, Generative AI patterns** | cloudscape.design/patterns/genai/user-authorized-actions. Published 2025-08-15, updated **2026-09-15**. Verified | **Best match for agent copy.** It covers approval dialogs, and there are sibling pages for gen-AI output label, loading states, thinking, agent management, in-flow user input, confidence signal, response regeneration, artifact previews, conversational history, follow-up questions and timeline overview | **Concrete copy rules and strings:** "Allow `tool`?" titles; scope options "Allow this time / Allow for this chat / Always allow"; resolved labels in the past tense ("Approved", "Approved automatically", "Request expired"); expiry copy that says what did *not* happen ("This request expired. Nothing was deployed."); don't preselect Approve on risky actions; for irreversible actions, type to confirm; no "please" or exclamation marks | **Very high** | **High** | © AWS, all rights reserved. Reference; write our own text |
| Apple HIG, Generative AI | …/human-interface-guidelines/generative-ai. Change log **2026-06-08**. Verified | Principles: keep people in control, disclose AI use, set expectations about limits, privacy and consent, inputs and outputs, revert and retry | Medium (principles, few strings) | Medium | Low–medium | © Apple |
| Shape of AI (Emily Campbell) | shapeof.ai, © 2025 | Pattern catalogue: Action plan, Verification, Controls, **Cost estimates**, Disclosure, Citations, Stream of thought, Footprints | Pattern-level, light on copy | High as a checklist of agent moments | Low | CC BY-NC-SA |
| Google PAIR Guidebook | pair.withgoogle.com/guidebook (chapters on explainability and trust, errors and graceful failure, feedback and control) | Uncertainty, confidence and error framing | Medium | Medium | Low | **CC BY-NC-SA 4.0** |
| Microsoft HAX Toolkit (18 guidelines) | microsoft.com/haxtoolkit/ai-guidelines. Confirmed live; guidelines come from a 2019 CHI paper; **no agent-specific additions** | Principles (make clear what the system can do and how well; support efficient correction) | Low for copy | Medium | Low | © Microsoft |
| Carbon for AI | (see above) | AI label and explainability placement only | Low | Medium | Low | © IBM |
| MCP specification, tools | modelcontextprotocol.io spec. States that a human should be able to deny tool invocations and that apps should confirm operations | Normative requirement, not copy | — | High | — | Open spec |

Agent permission-prompt wording: apart from Cloudscape, the material I found is blog commentary on approval fatigue (Smashing Magazine 2026-02, tianpan.co 2026-05). It is useful as rationale, but not as a standard.

### 1c. Chinese UI writing

| Source | URL / freshness | Coverage | Depth | Fit | Mechanically applicable | License |
|---|---|---|---|---|---|---|
| **Semi Design (Douyin) 文案规范** | semi.design/…; source at github.com/DouyinFE/semi-design/content/experience/content-guidelines/index.md plus index-en-US.md. Last commit **2026-01-05** | **H, bilingual.** Voice and tone; 语法 sections: abbreviations, acronyms, active voice, articles, **capitalization (sentence case for UI, with ✅/❌ tables)**, contractions, emoji, **dates and times** (24 h clock, relative timestamp ladder, `~` for ranges, duration formats in zh and en), Latin abbreviations, lists, dropdowns, **numbers** (thousands separators, number–unit space, currency), punctuation, pronouns, prefixes, UI elements | **Deep, with ✅/❌ tables throughout**, in Markdown | High: enterprise product UI, guidance for both en and zh | **High** | **MIT**, so text can be adapted with notice |
| **Ant Design 文案** | ant.design/docs/spec/copywriting-cn; source docs/spec/copywriting.zh-CN.md plus en-US. Last commit **2026-09-28**. Verified | M: 语言 (standpoint, concise, familiar words, consistent, important first, errors say what to do next), 语气 (use 你, not 您; don't mix 你 and 我 in one sentence; avoid 不能/请勿 commands), 大小写和标点 (Arabic numerals for stats; no 。 in buttons, titles or placeholders; sparing use of ！; space between CJK and Latin or digits). Separate spec pages for buttons and data format | Medium. The do/don't examples are images | High | Medium–high | **MIT** |
| **sparanoid/chinese-copywriting-guidelines (中文文案排版指北)** | github.com/sparanoid/chinese-copywriting-guidelines, ~15.9k stars, MIT | Typography only: CJK–Latin spacing, CJK–digit spacing, number–unit spacing, no space around full-width punctuation, no repeated punctuation, full-width punctuation, half-width digits, half-width punctuation inside complete English sentences, correct proper-noun case. Disputed items: link spacing, 「」 quotes | Good, with ✅/❌ | High | **Very high**: implemented by AutoCorrect and pangu | **MIT** |
| **Microsoft Chinese (Simplified) Localization Style Guide** | aka.ms/chinese-simplified-styleguide gives a 58-page PDF; PDF ModDate **2024-09-05** (index page updated 2025-05). Verified | H for localization: Microsoft voice in zh, inclusive language (gender), abbreviations, numbers, **punctuation tables**, error messages, keys and shortcuts, **"Copilot predefined prompts"** | Deep, with en→zh example tables | High (software UI) | Medium. Note that it prescribes a **half-width colon plus space in software UI** ("错误: %1"), which differs from sparanoid, Ant and our rule | © Microsoft. Reference |
| W3C clreq (中文排版需求) | w3.org/TR/clreq. **Group Note Draft, 2026-11-04**. Verified | Typesetting: punctuation width, line breaking and kinsoku, Han–Western mixing (≤ ¼ em spacing) | Very deep, normative | Background for CSS and typesetting, not copy | Low | W3C document license |
| TDesign (Tencent) 文案 | tdesign.tencent.com/design/copywriting responds 200 but is JS-rendered, and the source is not in Tencent/tdesign | **Unverified** | — | — | — | — |
| Arco Design (ByteDance) 文案 | arco.design/docs/spec/copywriting is JS-rendered | **Unverified** | — | — | — | — |
| Alibaba Fusion | fusion.design is live; no copywriting page found | Unverified | — | — | — | — |
| Apple zh HIG terminology | HIG is not localized to zh in a fetchable form. Apple's localization glossaries (applelocalization.com) need a developer login | Unverified | — | — | — | — |
| 少数派 style guide | Not checked; not a primary UI source | — | — | — | — | — |

### 1d. Terminology sources

| Source | URL / freshness | Use for us | License |
|---|---|---|---|
| **Microsoft Terminology** (replaces the retired Language Portal) | learn.microsoft.com/globalization/reference/microsoft-terminology (page 2024-05). Searchable through a Power BI report; **TBX download** MicrosoftTermCollection.zip from the Download Center | Generic UI vocabulary (取消, 重试, 设置, 工作区…), ~100 languages, machine-readable TBX | Microsoft terms of use; usable as a reference glossary |
| VS Code language pack zh-Hans | github.com/microsoft/vscode-loc …/zh-hans/translations/main.i18n.json, last commit 2026-12-03 | Closest dev-tool precedent for chat, agent, tool approval and session strings. Copilot Chat's own zh strings are **not public** | MIT |
| GitHub Docs zh | docs.github.com/zh/copilot… | **Machine-translated docs**, inconsistent (代理 / 智能体 / 代理人; 令牌). Weak evidence | CC BY 4.0 (docs) |
| Mozilla (Transvision / Pontoon) | Firefox genai strings: "AI chatbot" → AI 聊天机器人; "New chat" → 开启新对话 | Consumer-browser register only; no agent, token or prompt terms | MPL |
| Open-source AI apps (locale files) | LobeHub (2026-12-09), Dify (2026-12-09), Open WebUI (2026-12-07), Roo Code (archived 2026-05) | Real UI strings, key-aligned en↔zh. Used for section 4 | Various OSS |
| Commercial AI products (zh docs) | Claude Code docs zh-CN, ChatGPT help zh-hans-cn (machine-translated), Trae docs.trae.cn, Kimi CLI and platform, Qoder docs zh, Lingma (now "Qoder CN"), CodeBuddy. Cursor's zh docs are **gone**: cursor.com/cn/docs redirects to English, so I used Wayback snapshots from Dec 2025 to Mar 2026 | Used for section 4 | Reference only |

### 1e. Enforcement tooling

| Tool | Freshness | What it enforces | Fit for us | License |
|---|---|---|---|---|
| **AutoCorrect** (huacnlee/autocorrect) | Last commit 2026-06-23, release v2.16.x. ~1.7k stars | CJK–Latin and CJK–digit spacing, full-width/half-width punctuation, no space around full-width punctuation, fullwidth→halfwidth alphanumerics. `--lint`, `--fix`, JSON output, CI and GitHub Action, VS Code. **Parses 28+ file types (JSON, YAML, JS/TS) and checks only strings and comments.** `.autocorrectrc` with `textRules` and an experimental `spellcheck.words` dictionary | **Primary zh typography linter.** Runs straight on our TS/JSON message catalogs | MIT |
| **Vale** (errata-ai/vale) | v3.30.0, 2026-12-05 | English style rules (existence, substitution, capitalization). **Views** (dasel for JSON/YAML/TOML; tree-sitter for code) lint selected string values in catalogs. `Vocab` accept/reject lists. Ready-made Google and Microsoft packages (MIT). Substitution `nonword: true` drops `\b`, which in principle allows CJK substring matching (not documented for Chinese; needs testing) | **Primary English linter.** Possible for zh-forbidden-term lists | MIT |
| textlint + prh | textlint v16.1.4 (2026-11-30); textlint-rule-prh 6.1.1 (2026-10); prh 7.0.0 (2026-11) | prh is a YAML dictionary of `expected` / `patterns` regexes. Language-agnostic, so it works for Chinese term replacement | Good **single-language** forbidden-term check for zh | MIT |
| textlint-rule-zh-* / preset-zh-technical-writing | **Stale: last published 2021–2022** | Spacing and punctuation rules that AutoCorrect already covers | Do not adopt | MIT |
| @lint-md/core | 2.6.1, 2026-11 | Chinese Markdown typesetting | Docs only, not UI catalogs | MIT |
| **Key-aligned glossary check (custom)** | — | None of the tools above can check **pairs**, e.g. "if en[key] contains *approve*, zh[key] must contain 批准 and must not contain 审批 or 通过". That needs a ~100-line script over our en/zh catalogs | **Required for (b)** | ours |

---

## 2. Recommendation

**Primary English benchmark: Google developer documentation style guide, with GitHub Primer content as the UI-pattern layer.**
- Google is current (2026-10-09), developer-focused, and atomic enough for an agent to apply.
- It is the only top-tier guide under a license (**CC BY 4.0**) that lets us adapt text verbatim with attribution.
- It ships as a maintained Vale style, which gives us enforcement for free.
- Primer is the closest product to ours: a developer tool in the same component idiom as shadcn. Its rules on sentence case, imperative verbs on buttons, empty states, degraded experiences and RelativeTime fill the product-pattern gaps that Google leaves.
- Use the Microsoft Writing Style Guide as the tie-breaker word list (not adaptable text), and GOV.UK (OGL) for plain-English error, number and date wording.
- Don't follow Vercel's Title Case buttons. Do take its machine-checkable rules: ellipsis character, nbsp between number and unit, specific labels.
- Polaris is no longer a usable benchmark: its content guidelines were removed.

**AI and agent copy benchmark: AWS Cloudscape Generative AI patterns, with Apple HIG Generative AI for principles.**
- Cloudscape is the only source with concrete, current (2026-09) strings for approval dialogs, scope options, resolved states, expiry, irreversible actions, thinking and loading states, and agent management. That maps almost one-to-one onto our approval, tool-call and session components.
- Apple HIG Generative AI (2026-06) supplies the principles: disclose AI, set expectations about limits, keep people in control, revert and retry.
- Shape of AI provides the checklist of agent moments, including **cost estimates**. Write our own text, because Cloudscape is all rights reserved and Shape of AI is NC.

**Primary Chinese benchmark: Semi Design 文案规范 for copy, plus sparanoid 中文文案排版指北 for typography.**
- Semi is MIT, current (2026-01), stored as Markdown in the repo, **bilingual**, and built on ✅/❌ tables across capitalization, dates and times, numbers, punctuation and UI elements. That is the format we want to produce.
- sparanoid (MIT) is the de facto typography rulebook, and AutoCorrect implements it directly.
- Take two rules from Ant Design (MIT, 2026-09): use 你, not 您; and no 。 in buttons, titles or placeholders.
- Use the Microsoft zh-CN localization guide (2024) for localization judgment calls: gender-neutral wording, error-message register, the Copilot prompt-localization advice.
- Record a deliberate deviation from Microsoft: we use a full-width ： in UI, where Microsoft uses a half-width ":" plus space.

**Terminology source: our own glossary, seeded from Microsoft Terminology (TBX) for generic UI words and from the product survey in section 4 for agent words.**
- No external glossary covers agent vocabulary consistently. Every product surveyed contradicts itself somewhere: LobeHub renders "agent" five ways, Claude Code uses both 计划模式 and "plan mode", and VS Code mixes 代理 and 智能体.
- So the glossary must be ours. The TBX download is still available, so we can look up 取消, 重试, 设置 and similar by machine.
- VS Code zh-Hans (MIT, 2026-12-03) is the best single dev-tool precedent to cite.

**Enforcement: three layers.**
1. **AutoCorrect** in CI on the zh catalogs, for spacing and punctuation. Add `textRules` for intentional exceptions.
2. **Vale** with `BasedOnStyles = Google` (trimmed), plus a `PenguinKit` style for English UI rules: sentence case on buttons, banned words ("please", "oops", "simply"), and the en side of the glossary. Point it at the catalogs with a dasel **view**.
3. **A custom key-aligned glossary checker**, the only thing that enforces en↔zh pairs. Keep the glossary in one YAML file: `en`, `zh`, `forbidden_zh[]`, `keep_english`, `notes`. The script walks the en/zh catalogs by key, flags a zh value that lacks the required term or contains a forbidden variant, and emits AutoCorrect-style JSON for CI.
   - Optionally generate a prh YAML or a Vale substitution rule from the same file, for editor squiggles.
   - Skip textlint-rule-zh-*: it has been stale since 2021.

---

## 3. Proposed table of contents: DESIGN.md "Content" section

1. **Principles**: plain, specific, calm, consistent. Who "you" and "we" are (the product is "we" only in support contexts; the agent is never "we").
2. **Voice and tone**: a tone ladder by situation (routine, success, warning, error, destructive, blocked), with ✅/❌ pairs in en and zh.
3. **Mechanics (English)**: sentence case; when Title Case is allowed (proper nouns, product names); punctuation (no period on buttons, titles or single-sentence tooltips; ellipsis character; curly quotes in prose, straight quotes in code); contractions; abbreviations.
4. **Mechanics (Chinese)**: full-width punctuation; half-width digits; spaces between CJK and Latin text or digits; no spaces around full-width punctuation; 「」 vs “”; 你 not 您; no 。 in buttons, titles or placeholders; colon style; the `~` vs `–` range rule.
5. **Components**
   - 5.1 Buttons and links: a verb plus an object; the action keeps its name through the flow; destructive verbs.
   - 5.2 Form labels, placeholders and help text.
   - 5.3 Errors: what happened, why if known, what to do; no blame; no "oops"; inline vs toast vs page.
   - 5.4 Empty states: first use, no results, cleared, error-empty.
   - 5.5 Confirmations and destructive actions: title as a question naming the object; consequence line; type-to-confirm threshold.
   - 5.6 Success, toast and notification messages: past tense; no exclamation marks.
   - 5.7 Loading, progress and streaming states.
   - 5.8 Tooltips and keyboard shortcuts.
6. **Numbers, dates and units**: numerals; thousands separators; number + nbsp + unit; relative-time ladder (en/zh); absolute formats; durations; ranges; percentages; file sizes; **token counts** (1.2k / 1.2M; zh 1.2 万 or 1.2k, to be decided); **currency and cost** (fixed decimals per context).
7. **Truncation and overflow**: middle truncation for paths and IDs; end truncation for titles; always provide the full value in a tooltip; never truncate numbers or costs.
8. **Inclusive and global language**: gender-neutral wording; ableist idioms; no culture-bound idioms; text expansion budget for en↔zh.
9. **AI and agent copy**
   - 9.1 Naming: "the agent" (lowercase in running text) vs product names; the agent's self-reference is "I", never "we"; no human pretence.
   - 9.2 Status and progress: thinking, running a tool, waiting for you, stopped, failed; tense rules.
   - 9.3 Tool calls: the tool name in code style, plus a plain-language summary.
   - 9.4 **Approvals**: "Allow `tool`?" title; scope options (this time / this session / always); risk wording; never default-focus Approve on a destructive call; resolved states (Approved, Denied, Approved automatically, Expired, with what did not happen).
   - 9.5 Uncertainty and limits: hedging words allowed and banned; no false confidence; when to show a source.
   - 9.6 Errors from models and providers: rate limit, context full, auth, network; each with a next step.
   - 9.7 Cost and usage: tokens, context-window meter, money; estimates vs actuals; rounding.
   - 9.8 Disclosure: labelling AI-generated content and changes.
10. **Terminology**: link to the glossary file, with rules for keeping English (Agent, Token, MCP) and spacing it.
11. **Localization workflow**: keys, ICU plurals, placeholders, `translate="no"`, review checklist.
12. **Enforcement**: AutoCorrect, Vale, the glossary check; how to suppress a check; how to add a term.
13. **References and attribution**: Google (CC BY 4.0), Semi (MIT), Ant (MIT), sparanoid (MIT), GOV.UK (OGL).

---

## 4. Draft core term table

Legend:
- ⚠ = the products disagree, so we have to decide.
- "Ours" = the count of matches in tracked `packages/**/*.{ts,tsx,json}` on 2026-12-09. These are rough substring counts, and "Agent" includes English source text.

Product abbreviations: CC = Claude Code docs; CAPI = Claude API docs; GPT = ChatGPT help (machine-translated); Cur = Cursor (archived zh docs); VSC = VS Code core zh-Hans; GHD = GitHub Docs zh (machine-translated); Lobe = LobeHub; OWUI = Open WebUI; Roo = Roo Code; CB = CodeBuddy.

| # | en | Recommended zh | Alternatives seen → who uses them | Ours today | Notes |
|---|---|---|---|---|---|
| 1 | session | **会话** | 会话: CC, Cur, Trae, Kimi, Qoder, CB, VSC, Lobe, Dify, GHD. Unanimous | 会话 447 | Settled |
| 2 | conversation / chat (the message thread) | **对话** | ⚠ 对话: CC, Trae, Kimi, Qoder, CB, Lingma, OWUI, Lobe (mostly), Roo. 聊天: GPT, VSC, Cur ("聊天输入框"), Firefox. 会话: some Lobe, Dify and Trae strings | 对话 372 | Decide whether a session and its conversation are distinct objects. If they are, 会话 = session (a container with state) and 对话 = the thread. Avoid 聊天 in a work tool |
| 3 | agent | **Agent** (keep English, capital A in zh) | ⚠ Agent: Dify, Cur, Kimi CLI, CB (partly), Lobe (partly). 智能体: GPT, Trae, Lingma, Qoder IDE, Kimi platform, CAPI, new VSC strings, OWUI. 代理: CC, CB, GHD, Roo, old VSC. 助理 / 助手: Lobe | Agent ≫; **智能体 148**, 代理 19 | Biggest split. 智能体 is gaining (VSC is migrating to it, and the Alibaba and ByteDance products use it). 代理 collides with network proxy. Keep "Agent" per the current house style, but then **forbid 智能体 and 代理** in UI. Alternative: switch everything to 智能体 |
| 4 | sub-agent | **子 Agent** | ⚠ 子代理: CC, Cur, Qoder CLI, CB, GHD, VSC (partly), Lobe. 子智能体: Trae, Qoder IDE, VSC (partly), OWUI. 子 Agent: Kimi | 子 Agent 9 | Follows #3 |
| 5 | workspace | **工作区** | 工作区: CC, Cur, Trae, Kimi, Qoder, VSC, Lobe, Roo, Lingma. 工作空间: GPT, OWUI, Dify (mostly) | 工作区 100, 工作空间 0 | Settled. Forbid 工作空间 |
| 6 | approve (verb or button) | **批准** | ⚠ 批准: CC, VSC, Lobe, Roo, Dify, CB, Qoder, Kimi. 允许: VSC, OWUI, Qoder ("Allow" for tool calls). 通过: Lobe ("全部通过"). 确认 / 采纳: Cur, Lingma | 批准 57, 允许 82 | Split **approve → 批准** (a decision on a request or plan) from **allow → 允许** (a permission scope: 本次允许 / 本会话内允许 / 始终允许) |
| 7 | approval (noun: the request or the process) | **审批** | 审批: Trae ("权限审批", 手动审批 / 自动审批), Qoder ("审批流程"), Cur, Kimi ("审批与确认"), GHD | 审批 80 | Use 审批 only for the noun or system ("审批请求", "自动审批"); use 批准 for the button. Make sure the button never says 审批 |
| 8 | deny / reject | **拒绝** | 拒绝: unanimous (CC, VSC, Lobe, Roo, OWUI, Qoder, CB) | 拒绝 94 | Settled |
| 9 | auto-approve | **自动批准** | ⚠ 自动批准: Lobe, VSC, Roo. 自动审批: Trae. 自动运行: Cur, Trae ("auto-run" for commands) | — | Follows #6 and #7 |
| 10 | tool call | **工具调用** | 工具调用: all except 工具使用 (CAPI for "tool use", Lingma) | 工具调用 47 | Settled. "Tool use" as a capability → 工具使用 |
| 11 | context window | **上下文窗口** | 上下文窗口: CC, GPT, Cur, Trae, Kimi CLI, Qoder, VSC, OWUI, Lobe. 上下文长度: Kimi platform, Roo, Lobe (as "Context length") | 14 | Settled. 上下文长度 only for a model spec ("context length") |
| 12 | token (LLM unit) | **Token** (keep English) | ⚠ Token / token: CC (lowercase), GPT, Cur, Kimi, Dify, Lobe, Roo, OWUI. 令牌: CAPI, VSC, GHD | Token 1058, 令牌 17 | Keep "Token" for LLM tokens. Reserve **令牌** for **auth or access tokens** (Dify, OWUI, Lobe all split them this way). Decide case: "Token" (recommended) vs "token" (CC). Counter: "1,200 个 Token" |
| 13 | prompt | **提示词** | ⚠ 提示词: CC, GPT, Trae, Kimi, Lingma, Qoder, Dify, Roo, OWUI. 提示: CAPI, VSC, GHD. "prompt" kept: Cur (glossed) | 提示词 59 | 提示 collides with "hint" or "tip" (提示信息). Recommend 提示词; forbid bare 提示 for prompt |
| 14 | system prompt | **系统提示词** | ⚠ 系统提示词: CC (mostly), Trae, Kimi, Qoder, Lingma, Roo, OWUI, Lobe. 系统提示: CAPI, VSC, CB, Lobe | — | Follows #13 |
| 15 | model | **模型** | Unanimous | — | Settled |
| 16 | run (noun: one agent or tool execution) / run (verb) | **运行** | 运行: unanimous for the verb. Noun: 运行 / 运行记录 (OWUI) / 运行次数 (Dify, Lobe). 执行: Lingma, Dify (some) | 运行 459 | Settled for the verb. For the noun, prefer "一次运行" / "运行记录"; avoid 执行 |
| 17 | plan / plan mode | **计划 / 计划模式** | ⚠ 计划模式: CC (common-workflows), Cur nav, VSC, GHD, CB, Lobe. "Plan 模式": Cur body, Trae, Kimi. 规划: Qoder ("Plan（规划）"), Lingma, Lobe. Billing "plan" → 套餐 (Dify, Lobe) collides with 计划 in GHD | 计划模式 1 | Recommend 计划模式, and **always 套餐 for billing plans** so 计划 never means a subscription |
| 18 | checkpoint / rewind | **检查点 / 回退** | ⚠ 检查点: CC, Cur, VSC, Kimi, Roo. 存档点: Roo (settings). 快照: Qoder, Lingma ("快照回滚") | 检查点 10 | Recommend 检查点; 回退 for the rewind action, 恢复 for restore |
| 19 | thinking / reasoning | **思考 / 推理** | 思考 (Thinking, 思考中…): Lobe, VSC, Roo, Kimi. 扩展思考: CC. 推理强度 for reasoning effort: Lobe, Roo, Kimi, Qoder. Also 推理工作量 (Roo), 推理努力 (OWUI), 推理等级 (Trae) | 思考 59 | Recommend "思考中…" for the status, "推理强度" for the effort setting |
| 20 | MCP server | **MCP 服务器** | ⚠ MCP 服务器: CC, Cur, VSC, Lobe, Dify, GHD. MCP 服务: Qoder, Lingma, Kimi, Roo (partly). "MCP Server": Trae | — | Recommend MCP 服务器 |
| (also) | artifact | **产物** | ⚠ 工件: VSC, Lobe. 产物: OWUI, Lobe. English kept: Lobe | 产物 4 | Low priority |

Spacing: every official doc puts a space between CJK and Latin text ("Agent 会话", "MCP 服务器", "Plan 模式"). The exceptions are Lingma body text, half of Roo, and parts of GitHub Docs. Our catalogs have **70 unspaced CJK–"Agent" joins vs 557 spaced**. AutoCorrect will fix these.

---

## 5. Gaps

**Sources I could not verify**
- TDesign, Arco, Fusion, Material 3, Intuit, Apple zh glossaries and 少数派 were JS-rendered, returned 403, or required a login.
- Copilot Chat's zh UI strings are not public, so the VS Code column covers core strings only.
- The ChatGPT and GitHub Docs zh pages are labelled machine-translated, so they are weak evidence.
- Cursor's zh docs no longer exist; I used archived snapshots.

**No source covers these topics well for an agent tool, so we write them ourselves:**
- **Cost and token display.** Only Shape of AI names "cost estimates", and it gives no copy. Open questions: zh number formatting for large token counts (万 vs k/M), estimate vs actual wording, currency rounding.
- **How the agent refers to itself.** "I" vs product name vs no pronoun, and the zh equivalents (我 vs omit). No benchmark gives rules.
- **Uncertainty wording.** No allowed or banned hedge lists in either language. PAIR and HAX are principle-level only.
- **The session vs conversation vs run vs task object model.** Products use these words for different objects. The glossary depends on our product deciding the model first.
- **Truncation of paths, commands and diffs.** Primer has a little; nothing covers middle truncation of file paths or command lines.

**Conflicts to resolve explicitly in DESIGN.md**
- Colon width: the Microsoft zh guide uses a half-width colon plus space in software UI; sparanoid and Ant use full-width.
- Title Case (Vercel) vs sentence case.
- 「」 vs “” quotes (sparanoid lists this as disputed).
- Time-range separator: Semi uses `~`.

**Enforcement gaps**
- No off-the-shelf tool checks en↔zh pairs by key, so we must build the glossary checker.
- Vale's `nonword` matching is undocumented for Chinese.
- textlint's Chinese presets are unmaintained.
- AutoCorrect's spellcheck dictionary is experimental (LSP only).

**Our own drift, measured in tracked package sources**
- 智能体 appears 148 times and 代理 19 times alongside "Agent".
- 允许 (82) and 批准 (57) are used without a stated split.
- 对话 (372) and 会话 (447) are both used for the thread.

Decide terms #2, #3, #6–#7, #12 and #13 before writing the checker, then run it once to measure the cleanup.

**Licensing**
- Text we may adapt verbatim: Google style (CC BY 4.0), GOV.UK (OGL), Semi, Ant and sparanoid (MIT).
- Mailchimp, PAIR and Shape of AI are NC licenses.
- Cloudscape, Microsoft, Apple, Atlassian and IBM are all rights reserved: paraphrase only.
