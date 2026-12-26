# Penguin Kit Patterns layer: benchmark research

Date of research: 2026-12-09. Every URL below was fetched on that date unless marked *(search only)*. "Updated" is the date shown on the page. "n/s" means the page shows no date.

## 0. Headline findings

- **No single reference covers both general and agent patterns well.** General design systems stop at "AI label + chat". AI pattern libraries stop at principles, or at component APIs with no behaviour rules.
- **Carbon is the strongest general benchmark.** Patterns updated 2026-08-12, with decision tables, persistence rules, copy limits and do/don't lists.
  - **But Carbon for AI is thin for us.** It covers the AI label, explainability, AI-styled components and a pointer to the Carbon AI Chat repo. It has **no agents, streaming, stop, or HITL guidance**; the AI chat patterns page is IBM-internal (w3.ibm.com).
- **Primer is the closest in spirit to a developer tool.** It has 10 UI patterns, written as flowcharts and decision rules. Degraded experiences and Notification messaging are the best "which component when" pages anywhere.
- **Polaris patterns no longer exist publicly.** `polaris-react.shopify.com/patterns/*` returns a 301 to `shopify.dev/docs/api/polaris`, the web-components API reference, which has no patterns section. **Drop Polaris** as a benchmark.
- **Material 3 and Fluent 2 have no patterns sections.** M3 scatters some useful timing rules across component pages; for example, the loading indicator is for 200 ms–5 s waits and a progress indicator for anything over 5 s. Fluent 2's site has components only.
- **AI Elements now lives at ui.shadcn.com/docs/ai-elements, with Base UI variants (`/base/...`).**
  - It is the exact visual and API match for Penguin Kit: Confirmation, Tool, Task, Queue, Plan, Context, Sources, Inline Citation, Reasoning, Chain of Thought, all built on Item/Trace.
  - **Its pages are API and wiring docs, not behaviour guidance.** For example, the Confirmation page documents `approval-requested`, approved, `output-denied` and `needsApproval`, but gives no rules on when to ask or how to scope the approval.
- **For agent behaviour, the best primary sources are product docs, not pattern libraries.**
  - Claude Code's permission tiers and modes.
  - VS Code agent approvals (updated 2026-12-09).
  - Cursor run modes (updated 2026-11-23).
  - Together they define a de facto standard for permission UX: allow once, then session, then workspace or always; a deny rule beats an allow rule; a mode cycle; plan-approval choices.
- **AG-UI's event list is the best skeleton for the agent taxonomy.** Its categories:
  - Lifecycle; Text; ToolCall (Start/Args/End/Result); State; Activity; Subagent (Started/Finished/Error); Reasoning; interrupt as the RunFinished `outcome` (draft).
  - THINKING_* events are deprecated in favour of REASONING_*.
- **New and relevant: NN/g "Agent Harness: Definition" (2026-11-06).** It names exactly our product category and frames UX around permissions, context, limits (time, cost, steps) and visibility of pauses.

## 1. Comparison table

Scale for Depth, Fit and AI-friendliness: 1 = weak, 5 = strong.

Abbreviations in the Coverage column:
- **General patterns:** F = forms/validation, ELE = empty/loading/error, D = destructive confirm, N = notification hierarchy, S = search/filter, K = keyboard, O = onboarding.
- **Agent patterns:** St = streaming, HITL = approval, BG = long-running/background, Fail = failure/retry/interrupt, $ = cost/usage, MA = multi-agent, Ctx = context-window, Cit = citations, R = reasoning.

| Candidate | URL (updated) | Coverage | Depth | Fit (dev tool + shadcn) | AI-friendly | License / reuse |
|---|---|---|---|---|---|---|
| **Carbon Patterns** | carbondesignsystem.com/patterns/overview (2026-08-12; now also under `/building-blocks/core/patterns/`) | F, ELE (Empty, Loading, Disabled, Read-only states), D (Dialogs), N (Notifications), S (Filtering, Search), status indicators, overflow content, disclosures | **5**: decision tables, persistence matrix, copy limits ("toast ≤3 lines, action label ≤2 words"), do/don't | 4: enterprise and data-dense, close to a dev tool; IBM Plex aesthetic is heavier than shadcn | **5**: tables and rules translate directly into agent rules | Site repo Apache-2.0 (verify per page) |
| **Carbon for AI** | carbondesignsystem.com/guidelines/carbon-for-ai/ (2026-08-12) | AI label, explainability popover, AI-styled components with revert-to-AI, AI chat (repo pointer only) | 2–3: principles plus a few states (AI variant vs edited, revert) | 2: IBM "AI glow" styling clashes with shadcn restraint | 3 | Apache-2.0 code |
| **GitHub Primer UI patterns** | primer.style/product/ui-patterns/ (n/s) | ELE (Loading, Empty states, Degraded experiences), F (Forms, Saving), N (Notification messaging), O (Feature onboarding), progressive disclosure, navigation | **5**: flowcharts ("is success already evident?"), state lists, do/don't, a CLI-aware degraded mode | **5**: developer product, quiet aesthetic, closest to shadcn | **5**: explicit decision trees | primer/design repo MIT (docs) |
| **Atlassian DS** | atlassian.design/foundations/content/designing-messages (n/s); patterns index not fetchable (client-rendered) | ELE (empty state vs blank slate), N (info, warning, error messages), copy | 4 for message *copy* (the reason and the next step; verbs like "Try" and "Create") | 3 | 3; has `llms.txt` (tokens and components, not patterns) | Proprietary terms |
| **Polaris** | polaris-react.shopify.com/patterns → 301 to shopify.dev/docs/api/polaris | **None now**: the patterns were removed | n/a | n/a | n/a | n/a |
| **GOV.UK DS patterns** | design-system.service.gov.uk/patterns/ (n/s) | F (question pages, validation, check answers), ELE (service unavailable, problem-with-service, 404), D (confirmation pages), multi-task completion | **5**: research-backed, exact copy, error-summary behaviour | 2: citizen forms, not dense tools; still the gold standard for validation | 4 | **OGL v3**: reusable with attribution |
| **Material 3** | m3.material.io (n/s); no patterns section | ELE timing (loading indicator 200 ms–5 s, progress over 5 s), skeletons, content style | 2 | 2 | 2 | Apache-2.0 for code |
| **Fluent 2** | fluent2.microsoft.design (© 2026) | Components only; no patterns, no Copilot guidance public | 1 | 2 | 1 | MIT code |
| **Apple HIG: Generative AI** | developer.apple.com/design/human-interface-guidelines/generative-ai (**2026-06-08**: "added guidance for letting people refine results and providing feedback during content generation") | Transparency, privacy and consent, control (dismiss, revert, retry), expectations, refine and feedback during generation, non-AI fallback | 3: concrete prose, few states | 2: consumer and Apple platforms | 3 | Apple terms |
| **NN/g** | nngroup.com/topic/ai/; **/articles/agent-harness/ (2026-11-06)**; /articles/3-agent-context-roles/ (2026-09-18); /articles/disclose-ai-paced/ (2026-09-25) | Research basis for everything; agent harness (permissions, context, limits, pause visibility), context curation | 3: research and essays, not specs | 4 as a citation base | 2: essays | Paywalled reports; articles free to read, not to reuse |
| **shapeof.ai** (Emily Campbell) | shapeof.ai (© 2025, no per-page dates) | 57 patterns in 6 groups. Governors cover R (Stream of Thought), HITL (Action plan, Controls, Verification, Draft mode), $ (Cost estimates), Cit (Citations, References), memory and branches. Trust builders cover consent, disclosure, footprints. Tuners cover modes, connectors, model management. | 3: per page Description, Design considerations, Related, Examples (screenshots) | 3: consumer-gen-AI heavy; few coding-agent examples | 4: consistent page template | **CC BY-NC-SA**: can't copy into a commercial kit; cite and link |
| **Google PAIR Guidebook** | pair.withgoogle.com/guidebook-v2/patterns (n/s; 2nd edition, 2021 era) | 23 patterns in 8 questions: onboarding, expectations, explain, trust calibration, control vs automation ("Automate more when risk is low", "Let users supervise automation", "Give control back when automation fails"), errors | 2–3: principles plus examples; ML-product era, pre-agent | 2 | 3: question-indexed | CC BY-NC-SA 4.0 |
| **Microsoft HAX Toolkit** | microsoft.com/en-us/haxtoolkit/ai-guidelines/, /design-patterns/ (n/s; 2022–23 assets) | 18 guidelines across 4 phases (initially, during, when wrong, over time). Design patterns exist for 8 guidelines. | 3: each pattern is Problem, Solution, When to use, How, Benefits, Pitfalls | 2: pre-agent | **4**: the most rule-shaped AI source | Microsoft terms of use |
| **Vercel AI Elements (on ui.shadcn.com)** | ui.shadcn.com/docs/ai-elements (n/s) | St (Message, Scroller), HITL (Confirmation), Tool, Task, Queue, Plan, Ctx (Context), Cit (Sources, Inline Citation), R (Reasoning, Chain of Thought) | 2 for behaviour (API and wiring); 5 for component anatomy | **5**: the same stack and aesthetic as ours | 4: `llms.txt`, copy-in code, shadcn MCP | MIT |
| **LobeHub UI** | ui.lobehub.com (n/s) | Chat list and item, TokenTag ($/Ctx), Citation, FollowUp, Markdown, input | 1–2: component demos, no guidance | 3: our agent-component lineage, antd-style look | 3: ships `skills.md` and `llms.txt` | MIT |
| **assistant-ui** | assistant-ui.com/docs (n/s) | Tool UI, generative UI, attachments, branching, thread | 2: API | 4: Radix/shadcn-style primitives | 3 | MIT |
| **CopilotKit** | docs.copilotkit.ai (v1.x) | Generative UI (tool-based), HITL ("pause the agent and ask a person") | 2: API | 3 | 3 | MIT |
| **AG-UI protocol events** | docs.ag-ui.com/concepts/events (n/s; pre-1.0) | St, tool-call lifecycle, state, activity, **Subagent** (MA), **Reasoning**, interrupt (draft RunFinished outcome), errors | Taxonomy only | 5 as a backbone: every agent pattern maps to an event set | **5**: enumerated and machine-readable | MIT |
| **Claude Code permissions** | code.claude.com/docs/en/permissions, /permission-modes (n/s, current) | HITL tiers by tool type (read-only, bash, edit, web) with "don't ask again" scope per tier. Modes: default, acceptEdits, plan, auto, dontAsk, bypass. Shift+Tab cycle; plan-approval choices. | **5**: exact behaviour and scopes | **5**: same domain as PenguinHarness | 5: tables | Docs; cite |
| **VS Code / Copilot agent approvals** | code.visualstudio.com/docs/agents/approvals (**2026-12-09**); docs.github.com/en/copilot/how-tos/copilot-cli/allowing-tools | HITL: Allow Once / Skip / In this Session / Always Allow; per-host URL approval; separate request vs response approval; Manual / Assisted (LLM judge) / Allow all; "deny beats allow" | 5 | 5 | 5 | MIT docs (vscode-docs) |
| **Cursor run modes** | cursor.com/docs/agent/security/run-modes (**2026-11-23**) | HITL via auto-review classifier plus sandbox; BG (cloud agents never prompt, review afterwards) | 4 | 5 | 4 | Proprietary |
| **OpenAI Apps SDK UI guidelines** | developers.openai.com/apps-sdk/concepts/ui-guidelines (n/s; `ux-principles` now redirects to plugins planning docs) | Inline card, carousel, fullscreen, PiP; card anatomy limits (≤2 primary actions, 3–8 carousel items); don'ts | 4 for embedded UI | 3: tool-result cards | 4 | OpenAI terms |
| **Smashing: "Designing for Agentic AI" (Yocco)** | smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/ (2026-02-11) | 6 patterns: Intent Preview, Autonomy Dial, Explainable Rationale, Confidence Signal, Action Audit & Undo, Escalation Pathway | 3–4: sample copy plus **metrics thresholds** (override >10% means review; reversion >5% means disable automation) | 4 | 4 | Article; cite |
| *Add:* SetProduct "16 AI agent UI patterns" | setproduct.com/blog/ai-agent-ui-design-patterns (2026-09-21) | Grouped by phase (intent, plan, execution, checkpoint, result, audit): scope chips, editable plan, cost preview, dry run, step ledger, tool cards, reasoning disclosure, background mode, tiered gates, **batch approval**, interrupt and redirect, diff-first summary, confidence and gaps, action trail with undo, handoff | 3: concrete, vendor blog | **5**: closest list to our agent TOC | 4 | Blog; cite |
| *Add:* "Loopjacking" (arXiv 2609.21081) *(search only)* | arxiv.org/pdf/2609.21081 (2026-09) | HITL security: the approved action must equal the executed action; render the exact operation | Research | 5 as a constraint | n/a | arXiv |

## 2. Recommendation

### General patterns
- **Primary: Carbon Patterns.**
  - It is current (2026-08-12), the broadest (empty, loading, disabled, read-only, dialogs, filtering, notifications, forms, status indicators, overflow).
  - It is the most rule-shaped: notification type chooser, persistence and dismissal matrix, line and label limits, explicit don'ts. That shape is what agents can apply.
  - Its information density suits a desktop dev tool.
- **Co-primary for tone and decision trees: GitHub Primer UI patterns.**
  - Primer is a developer product, and its look is closest to shadcn.
  - Degraded experiences, Notification messaging (system / feedback / awareness, then banner vs inline, with flowcharts), Saving and Loading map almost directly onto agent-tool states.
  - Where Carbon and Primer disagree, follow Primer for look and density, and Carbon for completeness.
- **Secondaries:**
  - **GOV.UK** for forms, validation and error-summary copy (OGL: reusable with attribution).
  - **Atlassian** for message copy (empty state vs blank slate; reason plus next step).
  - **Material 3** for loading-time thresholds only.
  - **NN/g** as the research citation.
- **Drop** Polaris (patterns removed) and Fluent 2 (no patterns).

### Agent patterns
- **Primary for behaviour: coding-agent product docs, synthesized.**
  - Claude Code permissions and permission-modes, VS Code agent approvals, Cursor run modes.
  - They are the only sources that specify approval scopes, mode switching, classifier review and background-agent review in our exact domain, with current dates.
- **Primary for structure: AG-UI's event taxonomy.**
  - Each agent pattern page should declare which events drive it. For example, Tool approval = ToolCallStart/Args/End plus the interrupt outcome; Sub-agents = Subagent*; Reasoning = Reasoning*.
  - This makes the patterns machine-checkable and honest about states.
- **Primary for components: AI Elements on ui.shadcn.com.**
  - It is our visual and API baseline: each pattern page should say "built from Confirmation / Tool / Queue / Context…".
  - Penguin Kit's added value is the behaviour layer AI Elements lacks.
- **Secondaries:**
  - **shapeof.ai** for breadth and naming (cite only: NC-SA).
  - **Smashing / Yocco** for its six lifecycle patterns plus success metrics.
  - **SetProduct's 16** as a checklist of agent surfaces.
  - **HAX** for its Problem / Solution / When / Pitfalls page template; copy the format.
  - **Apple HIG Gen AI** (2026-06) for control, revert and refine during generation.
  - **NN/g Agent Harness** for framing.
  - **PAIR** for the automation-vs-control principle.
  - **Carbon for AI** only for the AI label and explainability (provenance marking).

### Page template to adopt (an HAX/Carbon hybrid that agents can apply)
1. **When to use / when not:** decision rules.
2. **Components:** Penguin Kit plus AI Elements equivalents.
3. **States table:** state, trigger (AG-UI event), UI, copy, exit.
4. **Behaviour rules:** timing, persistence, focus, keyboard.
5. **Copy:** strings in EN and ZH.
6. **Do / Don't.**
7. **References.**

## 3. Proposed Patterns TOC, with benchmarks

### A. Foundations of the patterns layer
| Page | Benchmark |
|---|---|
| How to use patterns (template, decision-rule format) | HAX pattern format; Carbon pattern overview |
| Choosing a surface: inline, popover, sheet, dialog, page | Carbon Dialogs and Disclosures; Primer progressive disclosure |

### B. General patterns
| Page | Benchmark (primary → secondary) |
|---|---|
| Forms and validation (inline vs summary, when to validate, saving) | GOV.UK Validation and Question pages → Primer Forms and Saving → Carbon Forms |
| Empty states (first use vs no results vs cleared vs error) | Primer Empty states → Atlassian empty state vs blank slate → Carbon Empty states |
| Loading (skeleton vs spinner vs progress; time thresholds) | Carbon Loading → Primer Loading → M3 loading and progress thresholds |
| Errors and degraded service (offline, provider down, partial) | **Primer Degraded experiences** → GOV.UK service-unavailable and problem-with-service pages |
| Disabled and read-only states | Carbon Disabled states and Read-only states → Primer (inactive vs disabled) |
| Confirming destructive actions (confirm vs undo vs type-to-confirm) | Carbon Dialogs → GOV.UK Confirmation pages → Smashing Action Audit & Undo |
| Notification hierarchy (toast, banner, inline, callout, modal, inbox) | **Carbon Notifications** (persistence matrix) → Primer Notification messaging (flowcharts) |
| Status indicators | Carbon Status indicators → Primer |
| Search and filter (command palette, faceted filter, saved filters) | Carbon Filtering and Search → Primer navigation |
| Keyboard-shortcut system (global vs scoped, discoverability, conflicts) | **Gap**; partial in Claude Code mode cycle and VS Code keybinding conventions |
| Onboarding and feature discovery | Primer Feature onboarding → PAIR onboarding questions → Apple HIG Gen AI (set expectations) |
| Overflow and truncation (long paths, logs, IDs) | Carbon Overflow content |

### C. Agent patterns
| Page | AG-UI events | Benchmark (primary → secondary) | AI Elements base |
|---|---|---|---|
| Agent presence and provenance (what the AI did vs the user did) | — | Carbon for AI (AI label, revert) → Apple HIG transparency → NN/g PACED | — |
| Streaming output (cursor, auto-scroll, stick-to-bottom, partial markdown, stop) | TextMessage* | AI Elements Message and Scroller → Apple HIG (refine during generation) → shapeof.ai | Message, Scroller |
| Tool calls (collapsed line, args, output, duration, errors) | ToolCall* | AI Elements Tool → SetProduct tool-call cards | Tool |
| Tool approval and permission scopes (once / session / project / always; deny precedence; batch approval; exact-operation rendering) | ToolCall* + interrupt outcome | **Claude Code permissions** + **VS Code approvals** → Cursor run modes → SetProduct tiered gates and batch approval → Loopjacking (exact op) | Confirmation |
| Permission modes and the autonomy dial (manual, accept edits, plan, auto, bypass) | — | Claude Code permission-modes → Smashing Autonomy Dial → PAIR "Automate more when risk is low" | — |
| Plans and intent preview (approve, edit or keep planning) | Activity*, State* | Claude Code plan approval → Smashing Intent Preview → shapeof.ai Action plan | Plan, Queue |
| Long-running and background tasks (detach, progress surface, needs-input badge, notify on done) | Run*, Step*, Activity* | Cursor cloud agents → SetProduct background mode → Carbon notifications (panel) | Task, Queue |
| Interruption, failure and retry (stop, steer mid-run, resume, retry with or without changes, partial results) | RunError, RunFinished outcome | Primer Degraded experiences → Smashing Escalation → SetProduct interrupt and redirect → PAIR "Give control back" | — |
| Review and undo (diff-first summary, checkpoints, action trail) | State* | SetProduct diff-first and action trail → Smashing Action Audit & Undo | — |
| Cost and usage (live tokens and cost, estimates, caps, budget warnings) | Custom/Raw | shapeof.ai Cost estimates → SetProduct cost preview → LobeHub TokenTag | Context |
| Context-window pressure (meter, thresholds, compaction notice, what got dropped) | — | AI Elements Context → NN/g context roles and libraries | Context |
| Multi-agent and sub-agents (tree vs lanes, attribution, rollup status, drill-in) | Subagent* | AG-UI Subagent events → **mostly gap** | Task, Trace |
| Reasoning display (closed by default, summary line, streaming, redacted or encrypted) | Reasoning* | AI Elements Reasoning and Chain of Thought → shapeof.ai Stream of Thought → SetProduct reasoning disclosure | Reasoning, Chain of Thought |
| Citations and sources (inline vs list, file:line for code, web sources) | — | AI Elements Sources and Inline Citation → shapeof.ai Citations → LobeHub Citation | Sources, Inline Citation |
| Confidence, verification and gaps ("verified / assumed / skipped") | — | SetProduct confidence and gaps → Smashing Confidence Signal → PAIR confidence | — |
| Asking the user (clarifying questions, forms inside chat) | interrupt | Smashing Escalation → OpenAI Apps SDK inline card rules → CopilotKit HITL | — |
| Generative and tool-result UI (cards inside the transcript) | ToolCallResult | **OpenAI Apps SDK UI guidelines** → assistant-ui Tool UI → CopilotKit generative UI | — |
| Feedback on responses (thumbs, regenerate, branch) | — | Apple HIG (feedback during generation) → shapeof.ai Regenerate and Branches → assistant-ui branching | — |

## 4. Gaps: where Penguin Kit would be original

1. **Approval scope as a first-class pattern.**
   - The scopes (once, session, project, always), deny-beats-allow, per-host fetch approval, and request-vs-response approval exist only as product docs (Claude Code, VS Code, Copilot CLI).
   - No design system or pattern library specifies the UI: how to show scope, how to revoke, how to show what an "always" rule would match, or how to batch approvals.
   - Add the Loopjacking constraint: the prompt must render the exact operation that will execute.
2. **Classifier or auto-review mode UX.**
   - Claude Code auto, Copilot Assisted and Cursor auto-review all delegate approval to a model. No one documents how to show "a classifier allowed this", when it blocked something, or how the user audits it afterwards.
3. **Multi-agent and sub-agent presentation.**
   - AG-UI has Subagent events, but no source has guidance on tree vs lanes, status rollup, attributing output to a sub-agent, nested approvals that bubble up from sub-agents, or cost per sub-agent.
4. **Context-window pressure.**
   - AI Elements has a meter only. No one covers thresholds (for example, warn at 80%), compaction notices, showing what was summarized or dropped, or letting users pin context.
5. **Background-task lifecycle across surfaces.**
   - This means detach, then a needs-input badge, then an OS notification, then return to a session with a diff-first summary, across desktop and web.
   - Only vendor blogs describe it, and only as observed practice.
6. **Cost and usage as a live budget.**
   - Pre-run estimates exist (shapeof.ai, SetProduct). Nobody specifies running cost during streaming, caps and the stop behaviour at a cap, or cost attribution to tools and sub-agents.
7. **Agent-flavoured keyboard system.**
   - No benchmark defines a shortcut system for agent tools: mode cycling, interrupt (Esc), approve or deny keys, jumping to the next pending approval, conflicts with editor and terminal shortcuts.
   - General design systems barely cover keyboard systems at all.
8. **Interruption semantics.**
   - The differences between stop, pause, steer (a message mid-run), cancel a tool, and resume after a crash or reconnect, with matching states and copy.
   - AG-UI's interrupt is still a draft; nobody has UI guidance for this.
9. **A streaming and long-output contract for dev tools.**
   - Stick-to-bottom vs reading lock, streaming terminal and log output, partial code blocks, and diff streaming.
   - Covered by no design system; AI Elements gives components only.
10. **Patterns written for agents to apply.**
    - Few sources are both rule-shaped and current. Penguin Kit can be the first to publish each pattern as decision rules, plus a states table keyed to protocol events, plus bilingual (EN/ZH) copy.
    - Shipping it via `llms.txt` and skills would match the LobeHub, Atlassian and shadcn trend.

## Sources (primary, fetched)
- https://carbondesignsystem.com/patterns/overview/ · https://carbondesignsystem.com/patterns/notification-pattern/ · https://carbondesignsystem.com/guidelines/carbon-for-ai/
- https://primer.style/product/ui-patterns/ · …/notification-messaging/ · …/degraded-experiences/
- https://design-system.service.gov.uk/patterns/
- https://atlassian.design/foundations/content/designing-messages/empty-state *(search only)* · https://atlassian.design/llms.txt
- https://shopify.dev/docs/api/polaris (the Polaris patterns redirect target)
- https://m3.material.io/components/loading-indicator/guidelines *(search only)* · https://fluent2.microsoft.design/
- https://developer.apple.com/design/human-interface-guidelines/generative-ai
- https://www.nngroup.com/topic/ai/ · https://www.nngroup.com/articles/agent-harness/
- https://www.shapeof.ai/ · https://www.shapeof.ai/patterns/stream-of-thought
- https://pair.withgoogle.com/guidebook-v2/patterns
- https://www.microsoft.com/en-us/haxtoolkit/ai-guidelines/ · https://www.microsoft.com/en-us/haxtoolkit/design-patterns/
- https://ui.shadcn.com/docs/ai-elements · https://ui.shadcn.com/docs/ai-elements/base/confirmation
- https://ui.lobehub.com/ · https://www.assistant-ui.com/docs · https://docs.copilotkit.ai/
- https://docs.ag-ui.com/concepts/events
- https://code.claude.com/docs/en/permissions · https://code.claude.com/docs/en/permission-modes
- https://code.visualstudio.com/docs/agents/approvals · https://docs.github.com/en/copilot/how-tos/copilot-cli/allowing-tools *(search only)*
- https://cursor.com/docs/agent/security/run-modes *(search only)*
- https://developers.openai.com/apps-sdk/concepts/ui-guidelines
- https://smashingmagazine.com/2026/02/designing-agentic-ai-practical-ux-patterns/
- https://www.setproduct.com/blog/ai-agent-ui-design-patterns
- https://arxiv.org/pdf/2609.21081 *(search only)*
