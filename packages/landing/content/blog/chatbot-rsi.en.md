---
title: "Code self-evolution with PenguinHarness: Building an offline Chinese chatbot with six agents"
date: 2026-12-14
category: practice
author: Chatbot-RSI Research Team
excerpt: "Six coding agents improved a Python standard-library chatbot over 34 tasks. A replay of 35 checkpoints shows how much of the improvement on public conversations carried over to held-out questions."
---

In [Chatbot-RSI](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi), we used PenguinHarness to coordinate six coding agents running `deepseek-flash`. The agents implemented conversation state, response routing, follow-up questions, knowledge, reasoning, and formatting. The exported program answers offline on a CPU using only the Python standard library. It makes no model calls at inference time.

Over roughly an hour, the agents completed 34 coding tasks and made 260 model requests. The final program passed 130 of 240 public development conversations (54.2%) and 34 of 96 held-out test conversations (35.4%). This post covers the experimental design, implementation, and evaluation protocol, then uses 35 saved results to examine when improvements carried over to new conversations.

## 1. Motivation

In our [GDPEVO experiment](/blog/gdpevo-self-evolution/), agents revised skill documents using feedback from enterprise tasks. We evaluated the resulting skills on held-out tasks. Inspired by Hugging Face’s [PyBot experiment](https://huggingfaceswarms-scaling-swarms.hf.space/), we used executable code as the artifact carried forward between rounds. We could then compare revisions on identical inputs under fixed grading rules without invoking the coding model again.

Consider the equipment loan in Figure 1. A tripod is available in room 203 of the student center for a 50 yuan deposit. A microphone is available in room 105 of the media building for 120 yuan. After selecting one, the user asks, “Where do I pick it up, and how much is the deposit?” Changing only the selection in the conversation history changes both parts of the correct answer.

<figure class="post-figure" data-widget="rsi-equipment"><figcaption>Figure 1. Which item does “it” refer to in the follow-up?</figcaption></figure>

This gives us two measurable questions. How should the controller decide which changes to keep when multiple agents work on separate modules? As the program passes more public examples, how much of that improvement carries over to scenarios the agents never saw?

## 2. Method

### 2.1 Assigning work to six agents

Recursive self-improvement (RSI) operates on the source code in this experiment. B0 provides the `Bot.reply(history)` interface, module loading, and reply selection. It contains no answer rules. Each task builds on retained code while model weights and grading criteria remain fixed.

<figure class="post-figure" data-widget="rsi-workflow"><figcaption>Figure 2. After evaluation, only the retained version carries over to the next round.</figcaption></figure>

We configured six [coding roles](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/roles-and-concurrency.md) with separate write permissions. The modules read shared conversation state through a common interface.

| Role | Identifier | Responsibility |
| :--- | :--- | :--- |
| Conversation state | `dialogue_state` | Track confirmations, corrections, withdrawals, amounts, and constraints |
| Response routing | `answer_routing` | Handle everyday exchanges, advice, and general replies |
| Follow-up | `followup` | Resolve references and ask for missing information |
| Knowledge | `knowledge` | Handle factual questions, usage, and conversions |
| Reasoning | `reasoning` | Extract conditions and calculate across turns |
| Formatting | `formatting` | Sort, deduplicate, reformat, and revise text |

### 2.2 Selecting changes

A batch starts from a common parent. Up to four tasks run concurrently, with at most eight model requests per task. The controller then retests each candidate in sequence against the latest retained version. This catches interference between agents even when they edit different files.

1. **Assign public failures.** The controller supplies examples, failure reasons, and notes from earlier attempts to the relevant role.
2. **Implement and check.** The agent edits its assigned files and runs `.local/self_check.py` against target examples and previously passed cases. The controller can also consolidate checked but uncommitted changes into a candidate.
3. **Retest the whole program.** The controller runs 240 development conversations and 45 public dialogue checks. A single previously passed item or check turning into a failure rejects the candidate. The controller then compares completed pairs, objective tasks, everyday tasks, and live checks.
4. **Record the decision.** Accepted code becomes the next starting point. Rejected candidates leave evidence of failures, replies, and module changes for subsequent tasks. See the [acceptance logic](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/workflow.py#L266-L296).

A candidate that fixes five questions and breaks one improves the total by four. The item-level regression check still rejects it. Section 5 examines a case from the run where these criteria produced different decisions.

### 2.3 Selecting a reply offline

The program takes alternating user and assistant messages, extracts confirmed facts from user messages, and passes the history and shared state to the answering modules. A module can return a candidate reply with a priority score or return `None` to defer.

The [entry point](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/bot.py) selects the highest priority and uses a fixed order to break ties. Priorities are assigned by the modules. Even a reply selected with a priority of 1.00 can fail the external grader if it omits a required detail.

## 3. Preparing the benchmark

### 3.1 Composition and isolation

The benchmark contains 432 synthetic Chinese conversations across 14 task types. All splits use the same proportions. Multi-turn dialogues account for 50%, objective single-turn tasks for 31.25%, and everyday exchanges for 18.75%.

<figure class="post-figure" data-widget="rsi-dataset"><figcaption>Figure 3. Task categories and a conditional discount example.</figcaption></figure>

| Split | Multi-turn | Objective | Everyday | Total | Keypoints |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Development | 120 (60 pairs) | 75 | 45 | 240 | 388 |
| Validation | 48 (24 pairs) | 30 | 18 | 96 | 149 |
| Test | 48 (24 pairs) | 30 | 18 | 96 | 146 |

During development, coding agents had access only to public examples and feedback. A separate evaluator held the validation and test sets and their additional probes. After development, the controller froze a shortlist. The evaluator compared B1 and the shortlisted versions on validation, locked the final program, and ran the held-out test once.

We subsequently replayed B0 and the retained program after each of the 34 tasks. Intermediate validation and test results shown below come from this retrospective replay and were unavailable to the coding agents.

### 3.2 Scoring

- **Dialogue pass rate** measures the fraction of conversations meeting all required checks, including the appropriate response action, required information, conflicts, and format.
- **Keypoint hit rate** counts required details separately. For instance, a reply can get the deposit right but miss the room number, earning partial credit while failing the dialogue.
- **Pair pass rates** count groups with at least one passing variant and groups with both variants passing. The second measure tests whether a response adapts when an earlier fact changes.

In Figure 3, a store offers 30 yuan off orders of at least 150 yuan. Starting with 128 yuan of cat food, adding 32 yuan of litter brings the total to 160 yuan, or 130 after the discount. Adding an 18 yuan toy instead gives a total of 146 yuan with no discount. Returning both possible amounts in one reply fails the conflict check.

The main evaluation supplies a fixed history and asks for the final reply. A separate set of 45 checks across [21 public dialogues](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/public-checkpoints.json) feeds the bot’s own responses back into the history. Each split also includes six paraphrases and six distraction probes, scored separately from the 432 main conversations.

## 4. Results

### 4.1 Performance across the three splits

Of 34 tasks, 33 produced valid candidates and 32 were accepted (94.1% of tasks). Round 6 broke a previously passed item. Round 33 produced no valid commit. Figure 4 plots the retained version after each task against cumulative model requests.

<figure class="post-figure" data-widget="rsi-scores"><figcaption>Figure 4. Validation and test scores come from a later replay. Select a legend entry to show or hide its curve.</figcaption></figure>

| Version | Requests to date | Development | Validation | Test |
| :--- | ---: | ---: | ---: | ---: |
| B0 | 0 | 0/240 | 0/96 | 0/96 |
| B1 | 8 | 1/240 | 1/96 | 1/96 |
| Round 4 | 21 | 16/240 | 4/96 | 4/96 |
| Round 13 | 85 | 51/240 | 17/96 | 14/96 |
| Round 22 | 157 | 80/240 | 25/96 | 24/96 |
| Final (R35) | 260 | **130/240** | **31/96** | **34/96** |

Round 1 implemented order-preserving deduplication and joining with a specified separator. It passed one item on each split. By Round 4, everyday conversation and routing rules passed all 45 public dialogue checks, yet the main development pass rate was only 6.7%. The checks could still detect regressions, but they could no longer measure the next 114 gains on development.

On test, the final program hit 70/146 keypoints (47.9%) and passed 35.4% of conversations. The 12.5 percentage point difference reflects how answers can satisfy some requirements while missing others, such as a correct deposit paired with an incomplete address.

### 4.2 Generalization before and after Round 22

Test error fell from 100% at B0 to 64.6% at the end. Aggregate test error never rebounded in this replay, but the rates of improvement on the two splits diverged.

<figure class="post-figure" data-widget="rsi-fit"><figcaption>Figure 5. Shading marks the period after round 22.</figcaption></figure>

| Interval | Requests | Dev gain | Test gain | Gap at end |
| :--- | ---: | ---: | ---: | ---: |
| B0 to Round 22 | 157 | 33.3 pp | 25.0 pp | 8.3 pp |
| Round 22 to final | 103 | 20.8 pp | 10.4 pp | 18.8 pp |

At Round 22 the program passed 80 development and 24 test conversations. Over the remaining 103 requests, it gained another 50 on development and 10 on test. Relative to the size of each split, the test gain was half the development gain. The gap in keypoint hit rates also widened from 0.8 to 12.2 percentage points.

Round 27 added checklist and itinerary revisions. Development gained six passes while test stayed at 26/96. Round 35 adjusted routing priorities for follow-ups. Development again gained six passes, but test rose from 30/96 to 34/96. Identical public gains had different implications for new inputs.

### 4.3 Performance by task type

The final version still failed 110 development questions. To distinguish limited coverage from sensitivity to wording, the [technical report](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/report/Chatbot-RSI-v1.0-Report-EN.pdf) groups the 14 task types by their results on development and test.

<figure class="post-figure" data-widget="rsi-skills"><figcaption>Figure 6. Each line connects the development and test pass rates for one skill.</figcaption></figure>

- **Relatively stable performance on four types.** Drafting notices, factual questions, multi-turn clarification, and rewriting. Knowledge passed 10/15 on development and 4/6 on test, both 66.7%.
- **Lower test scores on six types.** Formatting, social responses, revisions, reading supplied material, multi-turn calculation, and household advice. Multi-turn calculation fell from 14/20 to 1/8, a 57.5 percentage point gap. Some rules may depend on specific wording or scenarios.
- **Limited coverage on four types.** Multi-turn constraints, single-turn arithmetic, references, and single-turn clarification. Arithmetic passed 3/15 on development and 2/6 on test. Even repeated access to public examples left many calculation patterns uncovered.

A single test item changes the pass rate for its type by 16.7 or 12.5 percentage points. The groups identify rules worth investigating. Diagnosing a specific failure requires examining the actual input and reply.

### 4.4 Paired conversations and contributions by role

<figure class="post-figure" data-widget="rsi-contributions"><figcaption>Figure 7. Paired results count question pairs. Module gains count additional development questions passed.</figcaption></figure>

| Metric | Development | Validation | Test |
| :--- | ---: | ---: | ---: |
| Objective single-turn | 40/75 | 11/30 | 10/30 |
| Everyday | 30/45 | 7/18 | 8/18 |
| Multi-turn dialogues | 60/120 | 13/48 | 16/48 |
| At least one variant | 31/60 | 9/24 | 11/24 |
| Both variants | 29/60 | 4/24 | 5/24 |
| Keypoints | 233/388 | 65/149 | 70/146 |

On development, 29 of the 31 pairs with at least one pass also passed both variants. On test, only five of 11 did so. In the remaining six pairs, the program failed one branch after a change in context.

The [round ledger](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/results.tsv) attributes each increase over the last retained version to the role responsible for that change. Since several modules participate in reply selection, the attribution depends on integration order.

| Role | Tasks | Valid commits | Kept | Requests | Dev gain |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Routing | 6 | 6 | 6 | 48 | +36 |
| Formatting | 7 | 7 | 7 | 52 | +26 |
| Follow-up | 7 | 7 | 7 | 56 | +23 |
| Reasoning | 6 | 6 | 6 | 47 | +22 |
| State | 4 | 4 | 4 | 29 | +14 |
| Knowledge | 4 | 3 | 2 | 28 | +9 |
| **Total** | **34** | **33** | **32** | **260** | **+130** |

Routing added 36 passes and formatting added 26, together accounting for 47.7% of the increase. Only two of the four knowledge tasks were retained. The next section examines how a change to one module can affect the rest of the system.

## 5. Case studies

<figure class="post-figure" data-widget="rsi-cases"><figcaption>Figure 8. Module priority determines which reply to use. The evaluator scores that reply.</figcaption></figure>

### 5.1 Resolving references and requesting missing information

In Figure 8, the two equipment conversations end with the same question, “Where do I pick it up, and how much is the deposit?” The equipment selected earlier determines the answer. We retain the original Chinese replies below.

| Selection | Actual reply | Result |
| :--- | :--- | :--- |
| Microphone | 您要借的收音麦在媒体楼105室，押金120元。 | Pass |
| Tripod | 您要借的三脚架在学生活动中心203室，押金50元。 | Pass |

Both variants require a direct answer. A different pair on test changes the appropriate action. Two offices receive reimbursement claims depending on whether the amount reaches 2,500 yuan. Both conversations end with the user asking which room to visit.

When the history specifies 1,500 yuan, the program sends the user to room 108. When the user only confirms filling in the form, the program asks for the amount. Both responses pass.

The same distinction proved harder for the ride-fare pair in Figure 8. In the variant graded as requiring a question about the route, the bot returned “这个我先记着了，你再多说点背景，我帮你一起理理。” It asked for more context without identifying the missing route. The 0.15 in the chart is the routing priority of this general reply. The dialogue failed.

### 5.2 Detecting and correcting a routing regression

[Round 6](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-06.json) added factual rules. Retesting showed that `knowledge` had taken over an exam-planning question previously handled by `answer_routing`.

> **User**　距离研究生英语和政治考试只剩最后七天了，手头还有四套政治大题没背熟，但我只要熬夜过十二点第二天做英语阅读就头晕眼花，这最后一周该怎么排时间？
>
> **Round 6 candidate**　一个星期有七天，从星期一到星期日。
>
> **Final**　按时睡觉不熬夜，白天拆分背重点，抽空刷题。

The user asked how to schedule revision in the final week. The candidate explained that a week has seven days. In [Round 9](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-09.json), the agent added a check for personal requests. Combinations such as “我” and “怎么排” cause the knowledge module to return `None`, allowing another module to answer.

| Round | Before | Newly passed | Regressions | Candidate | Retained |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 6 | 20 | 5 | 1 | 24 | 20 |
| 9 | 27 | 5 | 0 | 32 | 32 |

Both changes fixed five items. Round 9 preserved the existing advice capability. The final reply recommends daytime revision and avoiding late nights. It satisfies the content rule but still omits a detailed schedule for the four sets of questions over seven days.

### 5.3 Following a change of topic

The four-turn exchange in Figure 8 moves from a title to films and then to music. In the third turn the program asks what the user is listening to. The user replies only with the title “《夜之向日葵》”. The program continues the music discussion and asks whether it is an instrumental piece or a song. All four checks pass.

Unlike a fixed history, this dialogue includes the question generated by the program itself. Its earlier response becomes part of the evidence needed to interpret the next message.

## 6. Discussion

PenguinHarness coordinated the assignment of public failures, concurrent coding, full-program retesting, independent selection, and evaluation. The agents produced 32 accepted changes across 34 tasks. The exported chatbot passed 34/96 held-out conversations without invoking a model. Three observations follow from the replay.

1. **Per-item checks detect regressions that totals hide.** Round 6 improved the total while replacing useful advice with an unrelated fact. Recording the selected module helped identify the conflict.
2. **Public gains and held-out gains need separate measurements.** After Round 22, the development pass rate improved by 20.8 percentage points and test by 10.4. Public scores alone would overstate the gains on new scenarios.
3. **Paired evaluation distinguishes partial success from consistent behavior.** On test, 45.8% of pairs passed at least one variant and 20.8% passed both. Comparing the two branches helps locate failures in extraction, state updates, or action selection.

This single run cannot establish which concurrency settings, models, or acceptance policies perform best. A controlled comparison could hold the request budget constant and evaluate independently authored scenarios with changed entities, values, and phrasing.

## Appendix A. Reproduction

### A.1 Verify existing versions

Download [Chatbot-RSI](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi) and run the following command from the repository root with Python 3.10 or later. This step needs only a CPU, with no API key or third-party Python packages.

```bash
python -X utf8 -B scripts/reproduce_l0.py
```

The script verifies the corpus and compares B0, B1, and the final program on all three splits with [summary.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/summary.json). Run the following example to compare the equipment variants directly.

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

### A.2 Rerun development in PenguinHarness

Run the full experiment on Linux or WSL. Follow the [reproduction guide](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/reproduction-guide.md) to set up separate development and evaluation accounts. The public repository includes every split. Move the validation and test sets and their probes into the evaluator’s isolated directory. Verify that the development account cannot read them, then start PenguinHarness under that account.

**Check the model configuration**

The screenshots below come from the [Chinese lab manual](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/Chatbot-RSI-Lab-Manual.pdf). On first launch, select **Set default model** (设置默认模型) above the message box to open the model library.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/chatbot-rsi-workbench-zh.webp" width="1282" height="863" loading="lazy" alt="The Chinese workbench shows the Set default model button above the message box" />

Select a model, enter your provider’s settings and choose **Test connection** (测试连通性). The loopback URL shown here is a placeholder. This checks the desktop chat model. The coding agents use `penguin-go/deepseek-flash`, so also authorize Penguin Go on the development service and verify that the model is available there.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/chatbot-rsi-model-settings-zh.webp" width="789" height="412" loading="lazy" alt="Model settings showing Test connection, a masked example key and the deepseek-flash model ID" />

**Check the evaluation workflow with synthetic questions**

From the project root, check the environment and run the controller on synthetic questions. The preflight verifies that the controller rejects regressions on previously solved questions and blocks a second opening of the test set.

```bash
python3 -B controller/setup_repro_env.py
python3 -B controller/preflight_chain.py --out /tmp/rsi-preflight.json
```

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/chatbot-rsi-preflight.webp" width="655" height="333" loading="lazy" alt="The environment is ready and both the regression and test reopening checks returned true" />

The `test_pair_counts` shown here refer to the synthetic pairs. Section 4 reports the experiment scores.

After preflight and role registration, verify isolation and scheduling with `controller/launch_wsl.py --check-only` and the environment arguments in the guide. For a real run, replace that flag with `--start-real`. The recorded run allowed four concurrent tasks and eight requests per task. Use the frozen `handoff.json` for [independent selection and testing](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/controller-operations.md). A new run incurs model costs and may yield different code and scores.

## Appendix B. All 35 checkpoints

The original numbering skips R02 during startup checks, so 34 tasks end at R35. Each row records the program retained at the end of a task, starting with B0. Sources are the [task ledger](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/results.tsv) and [three-split replay](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/report/trajectory_full.json).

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
