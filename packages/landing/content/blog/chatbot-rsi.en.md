---
title: "Six agents, one hour of automated research: Evolving an offline Chinese chatbot from zero"
date: 2026-12-14
category: practice
author: Chatbot-RSI Research Team
excerpt: "Humans set the goal and zero-regression gate; six coding agents ran 34 unattended rounds of hypothesis, code, retesting, and reporting in PenguinHarness to evolve a Python-stdlib offline Chinese chatbot from zero."
---

> **User**　距离研究生英语和政治考试只剩最后七天了，手头还有四套政治大题没背熟，但我只要熬夜过十二点第二天做英语阅读就头晕眼花，这最后一周该怎么排时间？
> *(Only seven days left before my grad English and politics exams, with four sets of essay questions left—but staying up past midnight wrecks my reading the next day. How should I schedule this last week?)*
>
> **Round 6 candidate**　一个星期有七天，从星期一到星期日。
> *(There are seven days in a week, from Monday to Sunday.)*

That was a real reply from Round 6 of [Chatbot-RSI](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi). The knowledge agent had just added a batch of factual rules. It fixed five new questions—pushing the candidate total from 20 to 24—but hijacked an exam-planning question the bot already answered. The controller reverted the entire patch and logged the failure. Three rounds later, the same agent read its own failure notes, added a guard for personal advice, and won all five gains back with zero regressions.

In our earlier [GDPEVO experiment](/blog/gdpevo-self-evolution/), agents evolved skill documents (`SKILL.md`). Inspired by Hugging Face’s [PyBot experiment](https://huggingfaceswarms-scaling-swarms.hf.space/), we moved the target to executable source code under a strict constraint: **language models only write code during development; the exported program runs offline on a CPU using only the Python standard library, with zero model calls at inference time.**

That flips the human role from writing rules to **setting the goal, sealing the test set, and holding the regression gate**. Given one research brief in PenguinHarness, six coding agents running `deepseek-flash` worked unattended for roughly an hour (34 tasks, 260 model requests), evolving a 0-score stub (`B0`) into a 26-file, 2,612-line offline program that passed **130/240 (54.2%)** public development dialogues and **34/96 (35.4%)** held-out test dialogues.

More revealing than the final score is what happened inside that hour: how the agents ran an autonomous research loop, where the learning curve split at Round 22, and why the same knowledge module later made a nearly identical interception on a tea-brewing question—yet slipped straight into the final build.

## 1. Setting the exam: How to test whether an offline bot reads context

Single-turn prompts are easy for rule-based code to game with keywords. Look at the equipment loan in Figure 1: a tripod is in room 203 of the student center (¥50 deposit), while a microphone is in room 105 of the media building (¥120 deposit). After choosing one, the user asks, “Where do I pick it up, and how much is the deposit?” Flip only the earlier choice, and both parts of the correct answer change.

<figure class="post-figure" data-widget="rsi-equipment"><figcaption>Figure 1. Which item does “it” refer to? Switch the earlier selection to see how the final offline bot adapts.</figcaption></figure>

To prevent canned answers, the [benchmark](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/benchmark-and-metrics.md) splits 432 Chinese dialogues in half: 216 single-turn tasks across eight skills, and 216 multi-turn dialogues arranged as **108 matched pairs**. Within each pair, the final question is identical; changing one earlier condition flips the required answer. Development (240), validation (96), and test (96) share the same skill proportions, with validation and test sealed away during development.

<figure class="post-figure" data-widget="rsi-dataset"><figcaption>Figure 2. Composition and turn lengths across the 432 benchmark dialogues. Switch the second breakfast constraint below to see how paired items block memorization.</figcaption></figure>

The grader tracks three measures: **dialogue pass rate** (right action, all required details, no conflicts, valid format), **keypoint hit rate** (crediting individual details like deposit vs. room number), and **strict pair pass rate** (both sides of a pair must pass). A separate set of 45 checkpoints across [21 live dialogues](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/public-checkpoints.json) feeds the bot’s own replies back into the history.

<details>
<summary>How the 432 dialogues were authored, checked, and sealed</summary>

1. **Draft by skill.** The [authoring script](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/authoring/author_corpus.py) starts a fresh Penguin Go Gemini Argon session per batch, generating the dialogue, reference answer, equivalent answer, plausible wrong reply, required details, and conflicts.
2. **Test the grader first.** The [assembly script](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/authoring/assemble_corpus.py) verifies that both acceptable replies pass while swapped pair answers, combined options, or echoed questions fail.
3. **Review and freeze.** The [manifest](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/corpus-manifest.json) logs reviews of 27 knowledge items and 29 pairs; nine flagged cases were repaired and re-checked, then frozen with SHA-256 hashes. Each split also carries six paraphrases and six distraction probes scored separately. Because 162 of the 216 multi-turn dialogues span two to four user turns, the results primarily test short-context constraint use.

</details>

## 2. How the agents run automated research

Hand-written rule systems usually break down because fixing one case silently ruins three others. Here, recursive self-improvement (RSI) operates directly on source code: `B0` provides only the `Bot.reply(history)` scaffold and returns a fallback string. Inside PenguinHarness, we configured six [coding roles](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/roles-and-concurrency.md) with disjoint write scopes while model weights and grading rules stayed fixed.

| Role | Identifier | Responsibility |
| :--- | :--- | :--- |
| Conversation state | `dialogue_state` | Track confirmations, corrections, withdrawals, amounts, and constraints |
| Response routing | `answer_routing` | Handle everyday exchanges, advice, and general replies |
| Follow-up | `followup` | Resolve references and ask for missing information |
| Knowledge | `knowledge` | Handle factual questions, usage, and conversions |
| Reasoning | `reasoning` | Extract conditions and calculate across turns |
| Formatting | `formatting` | Sort, deduplicate, reformat, and revise text |

Rather than one-shot code generation, each agent runs a compact **autonomous research cycle** within a budget of at most eight model requests per task (see the expandable shared work order `prompts/system.md` at the end):

1. **Read failures and memory, form one hypothesis.** The controller’s [`work_order()`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/main.py) supplies target development failures, previously passed items to protect, and same-role failure notes (`lane-notes`). The agent picks one reusable hypothesis instead of hard-coding IDs or answers.
2. **Edit in parallel and self-check.** Up to four roles branch from the same parent commit in parallel, implement a minimal rule in their assigned files, run `.local/self_check.py` with changed values, and commit a structured note (`Problem / Finding / Change / Result / Evidence`).
3. **Integrate sequentially under a zero-regression gate.** Even disjoint files can compete for the same user turn at runtime. The controller applies each candidate to the latest retained version and reruns all 240 development dialogues and 45 live checkpoints—**a single prior pass turning into a failure reverts the round** (see [acceptance logic](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/workflow.py#L266-L296)).
4. **Carry forward both code and failure evidence.** Accepted code becomes the new baseline; reverted patches still leave the lost item, wrong reply, and intercepting module in the role’s notes for the next round.

<figure class="post-figure" data-widget="rsi-workflow"><figcaption>Figure 3. Select Overview for the human–agent division of labor, or step through Rounds (synced with Figures 4 and 5). Hollow circles mark the two non-accepted rounds (R06 and R33).</figcaption></figure>

At runtime, [`bot.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/bot.py) extracts confirmed user facts, passes the history and shared state to all six modules, and picks the highest-priority candidate reply (a module returns `None` to defer).

The published run capped requests at 264 (the reproduction prompt defaults to 256). Once 260 requests were settled, four remained—too few to reserve another eight-request task—so the loop froze `handoff.json`. An isolated evaluator then selected and locked `R35` on the 96 validation dialogues, ran a **single blind test** on the 96 held-out dialogues, and replayed all 35 checkpoints to produce the trajectory and bilingual reports (see [summary.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/summary.json)). Coding agents never saw validation or test scores during development.

## 3. One hour of evolution: Where the curve splits at Round 22

Across 34 tasks, 33 produced valid candidates and **32 passed the zero-regression gate (94.1%)**. Figure 4 traces all 35 retained checkpoints across development, validation, and test (validation and test curves come from the post-test replay).

<figure class="post-figure" data-widget="rsi-scores"><figcaption>Figure 4. Pass rates, keypoint hits, and strict pair rates across all 35 checkpoints. Hollow circles mark R06 (reverted) and R33 (no commit); select any legend entry to toggle its curve.</figcaption></figure>

Four details stand out along the trajectory:

- **Two flat steps with different causes.** Round 6’s candidate reached 24 development passes but broke one prior pass and was reverted to 20; Round 33 produced no valid commit and stayed at 122.
- **Zero-regression only guards development.** Switch to **Strict pairs**: test passes stayed at 4 in Rounds 4 and 5, yet complete test pairs dropped from 1 to 0 as those passes shifted to separate pairs.
- **Live checkpoints saturated early.** By Round 4, everyday routing rules passed all 45 public checkpoints while main development pass rate was only 6.7%, leaving the next 114 gains invisible to that metric.
- **Partial credit outpaced full passes.** On test, the final bot hit **70/146 keypoints (47.9%)** versus **35.4%** full passes—a 12.5 pp gap from replies that got the amount right while missing the room number.

Flipping pass rate into **error rate** (Figure 5) exposes the run’s defining inflection at Round 22 (157 requests).

<figure class="post-figure" data-widget="rsi-fit"><figcaption>Figure 5. Development–test pass-rate gap and error curves. Shading marks the phase after Round 22.</figcaption></figure>

| Interval | Requests | Dev gain | Test gain | Gap at end |
| :--- | ---: | ---: | ---: | ---: |
| B0 to Round 22 | 157 | +33.3 pp | +25.0 pp | 8.3 pp |
| Round 22 to Final (R35) | 103 | +20.8 pp | +10.4 pp | 18.8 pp |

The zero-regression gate prevented any U-shaped rebound in test error (which fell from 100% to 64.6%), yet after Round 22 development gained another 50 passes while test gained only 10—cutting the relative held-out gain in half and widening the scissor gap from 8.3 pp to **18.8 pp**.

Identical public gains behaved very differently on new inputs: Round 27 added checklist and itinerary rewrites for +6 on dev and 0 on test (staying at 26/96), whereas Round 35 added threshold-and-option routing for the same +6 on dev while lifting test from 30/96 to **34/96**.

Breaking the final bot down across all 14 skills (Figure 6) separates genuine generalization from wording sensitivity and missing capacity:

<figure class="post-figure" data-widget="rsi-skills"><figcaption>Figure 6. Final bot performance across all 14 task types on development and test. Filter by regime or toggle raw counts.</figcaption></figure>

- **Relatively stable (4 skills):** Drafting, knowledge (66.7% on both splits), multi-turn follow-up, and multi-turn rewriting.
- **Lower on test (6 skills):** Formatting, social replies, corrections, reading material, multi-turn calculation (14/20 dev vs. 1/8 test), and household advice—suggesting later rules leaned on development phrasing.
- **Limited coverage on both (4 skills):** Multi-turn constraints, single-turn arithmetic (3/15 dev, 2/6 test), reference resolution, and single-turn clarification—showing **overall capacity underfitting** remains the primary bottleneck.

Figure 7 summarizes the pair outcomes and role contributions: on test, 11 of 24 pairs passed at least one side and **5 passed both** (six still failed when the earlier condition flipped). Across the six agents, `Routing` (+36) and `Formatting` (+26) delivered nearly half of all development gains, while `Knowledge` kept only two of its four tasks.

<figure class="post-figure" data-widget="rsi-contributions"><figcaption>Figure 7. Multi-turn pair outcomes across splits; switch to Roles for tasks, acceptances, and net development gains by agent.</figcaption></figure>

## 4. Three episodes: What automated research learned, and what slipped past

Aggregate curves show *how much* the bot improved; three close-up episodes show *how* automated research actually works—and where its guardrails stop.

### 4.1 Learning to generalize: What four failures taught Round 35

“Which room should I take the form to?”

At the end of Round 34, even after the user stated “total ¥1,200”, the bot replied with a generic request for more background. Remove the amount, and it gave the exact same fallback.

The [Round 35 work order](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-35.json) assigned two failed development pairs (travel claims and thesis binding, four dialogues total) to the follow-up agent. **Within each pair, the final question was identical; earlier turns determined whether to answer or ask.**

Rather than memorizing phrasing, the agent added one file, [`route_bands.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/lanes/followup/route_bands.py). It spotted a subtle trap: the travel dialogue contains two amounts—the assistant’s ¥2,000 threshold and the user’s ¥1,200 claim. Grabbing the last number anywhere in the transcript would misread ¥2,000 as the claim whenever the user omitted an amount. So it parsed assistant thresholds and user amounts separately:

```python
threshold, low, high = _threshold_bands(assistants)
amounts = _user_money(users)
if not amounts:
    return ask_for_amount()
room = high if amounts[-1] >= threshold else low
return answer_with_room(room)
```

Binding reused the same structure over cover materials. The whole-bot retest kept all 124 prior passes and 45 live checkpoints, adding six development passes. Even better, replaying the patch on **held-out validation and test pairs never shown to the agent** (Figure 8) shows the exact same logic routing ¥1,500 against a ¥2,500 threshold to room 108 and pricing embossed specialty covers—accounting for all four new test passes and both new validation passes.

<figure class="post-figure" data-widget="rsi-cases"><figcaption>Figure 8. Side-by-side replies from retained Round 34 and 35 versions across five matched pairs. The first two were assigned; the last three are retrospective held-out replays.</figcaption></figure>

An unassigned development pair (library overdue fees) also showed the rule’s boundary: without a card type, Round 35 correctly asked adult vs. child card (side B passed); given “adult card” and “4 days overdue”, it quoted “¥0.50 per day” without multiplying to ¥2 (side A failed). That explains why six new development passes yielded only two additional complete pairs (27 → 29).

> **Replay verification.** Removing `route_bands.py` from the [final source](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot) reproduces Round 34 byte-for-byte; both SHA-256 hashes match the retained [R34](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-34.md) and [R35](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-35.md) records. All 432 dialogues were replayed offline with the same [scorer](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/rule_score.py).

### 4.2 Learning to defer—and the interception that slipped past: Exam plan vs. tea water

Return to the opening “Monday to Sunday” reply. Placing **Round 6’s rollback** next to **a held-out tea-brewing pair** reveals both the strength and the blind spot of automated gating (Figure 9).

<figure class="post-figure" data-widget="rsi-interceptions"><figcaption>Figure 9. Two similar knowledge-module interceptions: the left was caught by zero-regression and fixed in R09; the right survived into the final build.</figcaption></figure>

**First interception (R06 → R09, caught by the gate).** In [Round 6](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-06.json), `knowledge` gained five items but displaced `answer_routing` on `development-single-life-010`. The controller reverted the code and wrote the lost item and intercepting module into [`knowledge.md`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/lane-notes/knowledge.md). When [Round 9](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-09.json) returned to the knowledge agent, it read that note and added a personal-advice guard in [`knowledge.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/knowledge.py):

```python
# _blocked(text)
if _PERSONAL_RE.search(text) and _ASK_ACTION_RE.search(text):
    return True

# answer(history, memory)
if _blocked(text):
    return None
```

Once “我” (I) and “怎么排” (how to schedule) triggered `_blocked`, `knowledge` returned `None` and [`answer_routing.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/answer_routing.py#L744-L745) reclaimed the reply at priority 0.60. Round 9 preserved all 27 existing passes and added five more. **The rollback discarded the code while passing forward the evidence needed to fix it.**

**Second interception (tea water, missed by the gate).** In held-out pair `test-pair-reference-002`, the context sets 100°C water for a clay pot (Pu-erh) and 85°C for a porcelain cup (Anji white tea). After picking one, the user asks what temperature to use—and the final bot answers both sides with “Under standard atmospheric pressure, pure water boils at 100°C.” Inside [`knowledge.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/knowledge.py#L282-L316), `_phase_answer` saw “water” and “degrees” in the final turn and hijacked the reply.

Why did zero-regression miss this one? Disabling `_phase_answer` in memory and rerunning all 240 development dialogues changes only three outputs: the boiling-point trivia item flips from pass to fail (dropping dev from 130 to 129), while the two similar development tea items (80°C porcelain gaiwan / 100°C clay pot) fail either way—trading a boiling-point hijack for a generic fallback.

Together, the two episodes draw a sharp line: **zero-regression catches any drop from 1 to 0, but cannot tell which of two 0-score replies is closer to what the user actually meant.**

## 5. Where automated research works—and where its boundaries lie

In one hour and 260 requests—with zero hand-written rules—six agents in PenguinHarness completed a full loop from reading failures and forming hypotheses to zero-regression gating, blind selection, and diagnostic reporting. Three takeaways stand out:

1. **Failure memory matters as much as rollback.** Reverting prevents backsliding; logging *which* item failed and *which* module intercepted it lets the next agent repair the conflict cleanly.
2. **Public and held-out gains must be tracked separately.** Without retrospective replay, Rounds 27 and 35 look identical on development (+6 each), hiding the difference between memorizing scenarios and learning reusable structure.
3. **Paired tests and blind-spot audits cover what zero-regression cannot see.** Zero-regression protects existing passes, not competing zero-score failures; turning blind spots like tea water vs. boiling point into paired regression items is where human researchers add the most leverage.

This single run cannot rank concurrency settings, models, or acceptance policies. Controlled runs under identical budgets—with held-out pairs that vary entities, numbers, and phrasing independently—would map those trade-offs more systematically.

## 6. Reproduce offline, or run your own automated research loop

### 6.1 Verify published results offline in seconds (zero cost)

Clone [Chatbot-RSI](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi) and run with Python 3.10+ on a CPU (no API key or third-party packages required):

```bash
python -X utf8 -B scripts/reproduce_l0.py
```

The script checks corpus hashes, reruns B0, B1, and Final across all three splits, and verifies them against [summary.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/summary.json). You can also invoke the final bot directly on the equipment pair:

```python
import sys
sys.path.insert(0, "results/bot-final")
from bot.bot import Bot

for item in ("三脚架", "收音麦"):
    history = (
        "社团借器材有两个地方：借三脚架去学生活动中心203室，押金50元；"
        "借收音麦去媒体楼105室，押金120元。",
        "清楚了，三脚架和收音麦的借用地点与押金标准都记下了。",
        f"我们刚商量好这次只去借{item}。",
        "好的，已经确定了你们这次要借的器材。",
        "那我去哪儿领它，押金交多少？",
    )
    print(Bot().reply(history))
```

### 6.2 Launch the full automated loop in PenguinHarness with one prompt

To watch six agents run preflight, 34 coding rounds, blind evaluation, and bilingual reporting from scratch, open a conversation in PenguinHarness (or another coding agent with workspace access) and paste **Full run** below—or send **1 Check**, **2 Code**, **3 Test**, and **4 Report** in order to inspect each stage.

<figure class="post-figure" data-widget="rsi-prompts"></figure>

The expandable [shared work order](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/730e66468876f7a03f6aa7707b8ab0911dcd647a28d095e2c7d0861c12c9a957/prompts/system.md) ([Apache 2.0](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/730e66468876f7a03f6aa7707b8ab0911dcd647a28d095e2c7d0861c12c9a957/LICENSE)) is appended automatically by the controller. To inspect the repository first, ask the agent to clone Chatbot-RSI and open the launch section in the README:

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/chatbot-rsi-clone-prompt-zh.webp" width="1282" height="863" loading="lazy" alt="A new PenguinHarness conversation with a Chinese prompt to clone Chatbot-RSI and open the launch instructions in the README" />

<details>
<summary>Choosing a host for an isolated live run</summary>

- **Linux:** requires user namespaces, Bubblewrap, `runuser`, and separate optimizer and evaluator accounts (see the [setup guide](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/reproduction-guide.md)).
- **Windows:** run inside a WSL environment meeting those requirements.
- **macOS or other systems:** connect to a compatible Linux VM or remote Linux host and run preflight and evolution there.

With the [full launcher](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/controller-operations.md), the evaluator holds the validation, test, and probe files. Confirm `started: false` and `sealed_permissions_and_hashes_checked: 4` before starting billable work; compiling the PDF reports also requires XeLaTeX.

</details>

## Appendix: All 35 checkpoints

Startup checks skipped R02, so 34 tasks end at R35. Each row records the version retained after that round, sourced from [results.tsv](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/results.tsv) and [trajectory_full.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/report/trajectory_full.json).

<details><summary>Expand all rounds (dialogues passed / keypoints hit)</summary>

| Round | Role | Decision | Requests to date | Dev | Val | Test |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| B0 | Baseline | Start | 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| R01 | Formatting | Kept | 8 | 1 / 1 | 1 / 1 | 1 / 1 |
| R03 | State | Kept | 13 | 5 / 5 | 2 / 2 | 1 / 1 |
| R04 | Routing | Kept | 21 | 16 / 35 | 4 / 13 | 4 / 12 |
| R05 | Follow-up | Kept | 29 | 20 / 40 | 5 / 14 | 4 / 12 |
| R06 | Knowledge | Reverted | 33 | 20 / 40 | 5 / 14 | 4 / 12 |
| R07 | Reasoning | Kept | 41 | 23 / 43 | 7 / 16 | 5 / 13 |
| R08 | Formatting | Kept | 45 | 27 / 55 | 9 / 22 | 7 / 19 |
| R09 | Knowledge | Kept | 53 | 32 / 60 | 10 / 23 | 8 / 20 |
| R10 | Follow-up | Kept | 61 | 34 / 65 | 10 / 23 | 8 / 20 |
| R11 | Reasoning | Kept | 69 | 38 / 72 | 11 / 24 | 8 / 20 |
| R12 | Formatting | Kept | 77 | 43 / 77 | 12 / 25 | 9 / 21 |
| R13 | Routing | Kept | 85 | 51 / 101 | 17 / 42 | 14 / 37 |
| R14 | State | Kept | 93 | 55 / 107 | 19 / 44 | 15 / 38 |
| R15 | Follow-up | Kept | 101 | 57 / 112 | 19 / 44 | 15 / 38 |
| R16 | Reasoning | Kept | 109 | 61 / 116 | 19 / 44 | 15 / 38 |
| R17 | Formatting | Kept | 117 | 63 / 122 | 21 / 50 | 17 / 44 |
| R18 | Routing | Kept | 125 | 67 / 131 | 22 / 54 | 18 / 47 |
| R19 | Follow-up | Kept | 133 | 71 / 135 | 22 / 54 | 20 / 49 |
| R20 | Reasoning | Kept | 141 | 72 / 136 | 22 / 54 | 21 / 50 |
| R21 | Formatting | Kept | 149 | 76 / 140 | 22 / 54 | 21 / 50 |
| R22 | Knowledge | Kept | 157 | 80 / 144 | 25 / 57 | 24 / 53 |
| R23 | Routing | Kept | 165 | 84 / 152 | 26 / 59 | 24 / 53 |
| R24 | State | Kept | 173 | 88 / 161 | 27 / 61 | 25 / 56 |
| R25 | Follow-up | Kept | 181 | 90 / 163 | 27 / 61 | 25 / 56 |
| R26 | Reasoning | Kept | 189 | 94 / 168 | 28 / 62 | 26 / 57 |
| R27 | Formatting | Kept | 197 | 100 / 186 | 28 / 62 | 26 / 57 |
| R28 | Routing | Kept | 205 | 105 / 200 | 28 / 62 | 28 / 64 |
| R29 | Follow-up | Kept | 213 | 108 / 205 | 28 / 62 | 28 / 64 |
| R30 | Reasoning | Kept | 220 | 114 / 211 | 28 / 62 | 29 / 65 |
| R31 | Formatting | Kept | 228 | 118 / 215 | 29 / 63 | 30 / 66 |
| R32 | Routing | Kept | 236 | 122 / 224 | 29 / 63 | 30 / 66 |
| R33 | Knowledge | No commit | 244 | 122 / 224 | 29 / 63 | 30 / 66 |
| R34 | State | Kept | 252 | 124 / 226 | 29 / 63 | 30 / 66 |
| R35 | Follow-up | Kept | 260 | 130 / 233 | 31 / 65 | 34 / 70 |

</details>
