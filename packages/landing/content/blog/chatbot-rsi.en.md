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

Open a conversation in PenguinHarness or another coding agent with workspace access. Copy **Full run** to run the experiment in one go. To review each stage, send **Check**, **Code**, **Test** and **Report** in order in the same conversation.

<figure class="post-figure" data-widget="rsi-prompts"></figure>

See [Appendix A.2](#a2-rerun-development-in-penguinharness) for host options.

The expandable [shared work order](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/730e66468876f7a03f6aa7707b8ab0911dcd647a28d095e2c7d0861c12c9a957/prompts/system.md) comes from Chatbot-RSI under [Apache 2.0](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/730e66468876f7a03f6aa7707b8ab0911dcd647a28d095e2c7d0861c12c9a957/LICENSE). The controller appends it to each role’s task automatically.

In Round 6 the knowledge agent fixed five questions and broke one about planning a week of revision. The controller discarded the code and recorded the question and the module that had intercepted it. When the agent returned in Round 9, it checked for personal advice requests before answering. **Each decision passes on both the retained code and a record of what went wrong.**

### 2.1 Assigning work to six agents

Recursive self-improvement (RSI) operates on the source code in this experiment. B0 provides the `Bot.reply(history)` interface, module loading, and reply selection. It contains no answer rules. Each task builds on retained code while model weights and grading criteria remain fixed.

We configured six [coding roles](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/roles-and-concurrency.md) with separate write permissions. The modules read shared conversation state through a common interface.

| Role | Identifier | Responsibility |
| :--- | :--- | :--- |
| Conversation state | `dialogue_state` | Track confirmations, corrections, withdrawals, amounts, and constraints |
| Response routing | `answer_routing` | Handle everyday exchanges, advice, and general replies |
| Follow-up | `followup` | Resolve references and ask for missing information |
| Knowledge | `knowledge` | Handle factual questions, usage, and conversions |
| Reasoning | `reasoning` | Extract conditions and calculate across turns |
| Formatting | `formatting` | Sort, deduplicate, reformat, and revise text |

### 2.2 From failed examples to the next task

<figure class="post-figure" data-widget="rsi-workflow"><figcaption>Figure 2. Select Overview to trace the feedback loop. The steps track development passes for retained versions only.</figcaption></figure>

A batch starts from a common parent. Up to four tasks run concurrently, with at most eight model requests per task. The controller then retests each candidate in sequence against the latest retained version. This catches interference between agents even when they edit different files.

1. **Assign public failures.** All six agents share [instructions](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/prompts/system.md) covering interfaces, priorities and self-checks. The controller’s [`work_order()`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/main.py) adds the allowed files, target examples, previously passed cases to protect and feedback from earlier attempts by that role.
2. **Implement and check.** The agent edits its assigned files and runs `.local/self_check.py` against target examples and previously passed cases. The controller can also consolidate checked but uncommitted changes into a candidate.
3. **Retest the whole program.** The controller runs 240 development conversations and 45 public dialogue checks. A single previously passed item or check turning into a failure rejects the candidate. The controller then compares completed pairs, objective tasks, everyday tasks, and live checks.
4. **Record the decision.** Accepted code becomes the next starting point. Rejected candidates leave evidence of failures, replies, and module changes for subsequent tasks. See the [acceptance logic](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/workflow.py#L266-L296).

Within a batch, each acceptance updates the baseline for the next retest. At the start of the next batch, the agents receive the retained source and relevant failure records. After the Round 6 rejection, Rounds 7 and 8 raised the development total from 20 to 27. The Round 9 candidate therefore had to preserve all 27 passes.

### 2.3 Stopping and selecting a final version

The controller reserved up to eight requests per task. Once 260 of the 264 requests had been used, four remained, too few to reserve another task. With all tasks idle, the controller froze the shortlist and source fingerprints in `handoff.json`.

The evaluator compared four versions on validation, wrote the winning commit to `final-lock.json` and tested that version once. R35 won. The other validation and test scores in Figures 4 and 5 come from a later replay. The coding agents never saw them during development. See the [run summary](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/summary.json).

### 2.4 Selecting a reply offline

The program takes alternating user and assistant messages, extracts confirmed facts from user messages, and passes the history and shared state to the answering modules. A module can return a candidate reply with a priority score or return `None` to defer.

The [entry point](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/bot.py) selects the highest priority and uses a fixed order to break ties. Priorities are assigned by the modules. Even a reply selected with a priority of 1.00 can fail the external grader if it omits a required detail.

## 3. Preparing the benchmark

### 3.1 How a dialogue becomes a benchmark item

Take a breakfast pair from the development set. Menu A offers plain soy milk and an egg for ¥12, B sweetened soy milk and a fritter for ¥9, and C plain soy milk and a pork bun for ¥10. Both users want unsweetened soy milk and ask which meal fits. One has a ¥10 limit. The other avoids pork. Changing one earlier constraint changes the correct answer from C to A.

1. **Draft by skill.** The [authoring script](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/authoring/author_corpus.py) starts a fresh Penguin Go Gemini Argon session for each batch. Drafts include a reference, another acceptable reply, a plausible wrong reply, required information and conflicting claims.
2. **Test the grader.** The [assembly script](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/authoring/assemble_corpus.py) checks that both acceptable replies pass. In the breakfast pair, swapping answers, returning A and C together or echoing the question should fail.
3. **Review and freeze.** The [manifest](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/corpus-manifest.json) records reviews of 27 knowledge questions and 29 pairs. Nine flagged cases were repaired and checked again, leaving no open flags. File fingerprints allow the controller to verify the decks before launch.

### 3.2 Composition of the 432 dialogues

Each of eight single-turn skills contributes 15 development, six validation and six test dialogues, for 216 in total. Each of six multi-turn skills contributes ten development pairs and four pairs per held-out split. That gives another 216 dialogues. A bot that gets exactly one side of every pair right would pass 108 multi-turn items and zero complete pairs.

<figure class="post-figure" data-widget="rsi-dataset"><figcaption>Figure 3. Select Turns to see dialogue lengths. Switch the second breakfast constraint to see which option qualifies.</figcaption></figure>

| Split | Multi-turn | Objective | Everyday | Total | Keypoints |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Development | 120 (60 pairs) | 75 | 45 | 240 | 388 |
| Validation | 48 (24 pairs) | 30 | 18 | 96 | 149 |
| Test | 48 (24 pairs) | 30 | 18 | 96 | 146 |

Task proportions are identical across splits. Dialogue lengths vary. Counting user messages, 162 of the 216 multi-turn dialogues span two to four turns. Only six reach seven turns. The results therefore tell us most about applying earlier constraints in relatively short exchanges.

### 3.3 Scoring

- **Dialogue pass rate** measures the fraction of conversations meeting all required checks, including the appropriate response action, required information, conflicts, and format.
- **Keypoint hit rate** counts required details separately. For instance, a reply can get the deposit right but miss the room number, earning partial credit while failing the dialogue.
- **Pair pass rates** count groups with at least one passing variant and groups with both variants passing. The second measure tests whether a response adapts when an earlier fact changes.

The main evaluation supplies a fixed history and asks for the final reply. A separate set of 45 checks across [21 public dialogues](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/public-checkpoints.json) feeds the bot’s own responses back into the history. Each split also includes six paraphrases and six distraction probes, scored separately from the 432 main conversations.

## 4. Results

### 4.1 Performance across the three splits

Of 34 tasks, 33 produced valid candidates and 32 were accepted. In Figure 4 the steps show the scores retained at the end of each round. The horizontal axis can show requests or rounds. The legend reports the change in conversation passes separately.

<figure class="post-figure" data-widget="rsi-scores"><figcaption>Figure 4. Validation and test scores come from a later replay. Select a legend entry to show or hide its curve.</figcaption></figure>

Two flat steps have different explanations. The Round 6 candidate passed 24 development items but lost a previous pass, leaving the retained total at 20. Round 33 produced no valid candidate, so the total stayed at 122. Both rounds used model requests without changing the retained code.

Select **Strict pairs** to see a genuine decline. Rounds 4 and 5 both passed four test items, three of them multi-turn. Two of those three belonged to one pair in Round 4. In Round 5 the three passes came from different pairs. Complete test pairs fell from one to zero. The regression check protects development items and public checkpoints only.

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

Round 27 added checklist and itinerary revisions. Development gained six passes while test stayed at 26/96. Round 35 used amounts and options to decide where to direct the user. Development again gained six passes, but test rose from 30/96 to 34/96. Identical public gains had different implications for new inputs.

### 4.3 Performance by task type

The final version still failed 110 development questions. To distinguish limited coverage from sensitivity to wording, the [technical report](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/report/Chatbot-RSI-v1.0-Report-EN.pdf) groups the 14 task types by their results on development and test.

<figure class="post-figure" data-widget="rsi-skills"><figcaption>Figure 6. Each row compares one final program on two different sets of questions.</figcaption></figure>

- **Relatively stable performance on four types.** Drafting notices, factual questions, multi-turn clarification, and rewriting. Knowledge passed 10/15 on development and 4/6 on test, both 66.7%.
- **Lower test scores on six types.** Formatting, social responses, revisions, reading supplied material, multi-turn calculation, and household advice. Multi-turn calculation scored 14/20 on development and 1/8 on test, a 57.5 percentage point gap. Some rules may depend on specific wording or scenarios.
- **Limited coverage on four types.** Multi-turn constraints, single-turn arithmetic, references, and single-turn clarification. Arithmetic passed 3/15 on development and 2/6 on test. Even repeated access to public examples left many calculation patterns uncovered.

A single test item changes the pass rate for its type by 16.7 or 12.5 percentage points. The groups identify rules worth investigating. Diagnosing a specific failure requires examining the actual input and reply.

### 4.4 Paired conversations and contributions by role

<figure class="post-figure" data-widget="rsi-contributions"><figcaption>Figure 7. Each pair belongs to exactly one group. Select Roles for tasks and net development gains.</figcaption></figure>

| Metric | Development | Validation | Test |
| :--- | ---: | ---: | ---: |
| Objective single-turn | 40/75 | 11/30 | 10/30 |
| Everyday | 30/45 | 7/18 | 8/18 |
| Multi-turn dialogues | 60/120 | 13/48 | 16/48 |
| At least one variant | 31/60 | 9/24 | 11/24 |
| Both variants | 29/60 | 4/24 | 5/24 |
| Keypoints | 233/388 | 65/149 | 70/146 |

On test, five complete pairs accounted for ten passes and six partial pairs contributed six more. Neither side passed in the remaining 13 pairs. That yields 16/48 for individual multi-turn dialogues and 5/24 for complete pairs.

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

Routing added 36 passes and formatting added 26, together accounting for 47.7% of the increase. Only two of the four knowledge tasks were retained.

## 5. Case studies

### 5.1 Round 35. What did four failures teach the bot?

“Which room should I take the form to?”

At the end of Round 34, the bot asked for more background even when the user had given the total of ¥1,200. Replace that amount with “I’ve attached the receipts” and it gave exactly the same reply. In the first conversation it could have named the room. In the second it needed to ask for the total.

The [Round 35 work order](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-35.json) assigned four failed development dialogues to the follow-up agent. One pair concerned travel claims, the other the price of binding a thesis. **Within each pair, the final question was identical. Only the earlier turns told the bot whether to answer or ask a question.**

<figure class="post-figure" data-widget="rsi-cases"><figcaption>Figure 8. Replies to the same inputs from the retained Round 34 and 35 versions. The first two pairs were assigned to the agent. The other three were replayed after the run.</figcaption></figure>

The agent added a single file, [`route_bands.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/lanes/followup/route_bands.py). The travel dialogue contains two amounts. The assistant gives the threshold of ¥2,000 and the user claims ¥1,200. Taking the last amount anywhere in the dialogue would produce ¥2,000 even when the user gave no total.

The new code reads each speaker’s turns separately. This pseudocode omits the checks for a destination question and a valid set of rules.

```python
threshold, low, high = _threshold_bands(assistants)
amounts = _user_money(users)
if not amounts:
    return ask_for_amount()
room = high if amounts[-1] >= threshold else low
return answer_with_room(room)
```

In A, ¥1,200 leads to room 302. In B, the list of amounts is empty, so the bot asks for the total. For binding, the code matches the cover material against a price list. Coated paper costs ¥15 per copy. If the user says only “follow the department’s requirements”, the bot lists three options and asks the user to choose.

The [whole-bot retest](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-35.md) preserved all 124 previous development passes and all 45 live checkpoints. The controller accepted the change. Looking up the six new passes by ID reveals two distinct outcomes.

| Development pairs | Round 34 | Round 35 | What changed |
| :--- | :---: | :---: | :--- |
| Travel and binding (assigned) | 0/4 | 4/4 | Both pairs now pass with and without the key detail |
| Carpool and library fees (outside the assignment) | 0/4 | 2/4 | Only A for the fare and B for the library fee pass |

When a borrower omitted the card type, Round 35 asked whether it was an adult or child card. Given an adult card and a book four days overdue, it quoted the daily rate of ¥0.50 and stopped short of calculating the ¥2 total. **Six additional dialogues passed, yet complete development pairs rose by only two, from 27 to 29.**

What carried over to other dialogues? Select “Test · Travel” in Figure 8. The threshold is now ¥2,500 and the destinations are rooms 108 and 305. The bot directs a ¥1,500 claim to room 108 and still asks for the total when it is missing. The travel and binding pairs account for all four new test passes. The supplies pair accounts for both new validation passes. The questions retain familiar wording, so this is evidence of transfer to new values and options. Transfer to new phrasing remains open.

> **Replay method.** Removing the single added file from the [final source](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot) reproduces the previous version. Both source hashes match the retained SHA-256 records for [Round 34](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-34.md) and [Round 35](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-35.md). We replayed all 432 dialogues against each version using the same [scorer](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/rule_score.py). The agent received no item-level validation or test feedback.

### 5.2 Rounds 6 to 9. What survived a rollback?

In Round 6 the knowledge agent fixed five items and broke one that had previously passed. The development total rose from 20 to 24. An item-by-item check exposed this change.

> **User**　距离研究生英语和政治考试只剩最后七天了，手头还有四套政治大题没背熟，但我只要熬夜过十二点第二天做英语阅读就头晕眼花，这最后一周该怎么排时间？
>
> **Round 6 candidate**　一个星期有七天，从星期一到星期日。
>
> **Final**　按时睡觉不熬夜，白天拆分背重点，抽空刷题。

The controller [reverted the Round 6 patch](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-06.json) and recorded `development-single-life-010` in the [knowledge lane notes](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/lane-notes/knowledge.md). The note identifies the interception. The new knowledge module had taken an exam-planning question away from `answer_routing`. The [controller appends the previous attempt](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/main.py#L274-L287) to the next work order for that role.

[Round 9](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-09.json) added a personal advice check. These two excerpts from the final [`knowledge.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/knowledge.py) show where it acts.

```python
# _blocked(text)
if _PERSONAL_RE.search(text) and _ASK_ACTION_RE.search(text):
    return True

# answer(history, memory)
if _blocked(text):
    return None
```

In the final version, “我” (I) matches the personal pattern and “怎么排” (how to schedule) matches the action pattern. With no candidate from knowledge, the existing advice from [`answer_routing.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/answer_routing.py#L744-L745) wins at priority 0.60.

| Round | Before | Newly passed | Regressions | Candidate | Retained |
| :--- | ---: | ---: | ---: | ---: | ---: |
| 6 | 20 | 5 | 1 | 24 | 20 |
| 9 | 27 | 5 | 0 | 32 | 32 |

Other modules gained seven passes in Rounds 7 and 8, so Round 9 started at 27. Each knowledge attempt gained five passes. Round 9 also preserved all 27 existing passes, so the controller carried the change forward. **The rollback discarded the Round 6 code while keeping the failure record available to the next agent.**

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

The [full prompt in Section 2](#2-method) asks the agent to check the host. To inspect the repository first, ask it to clone [Chatbot-RSI](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi) and open the launch section in the README, as shown below.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/chatbot-rsi-clone-prompt-zh.webp" width="1282" height="863" loading="lazy" alt="A new PenguinHarness conversation with a Chinese prompt to clone Chatbot-RSI and open the launch instructions in the README" />

<details>
<summary>Choosing a host for a live run</summary>

- **Linux** requires user namespaces, Bubblewrap, `runuser` and separate optimizer and evaluator accounts. See the [setup guide](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/reproduction-guide.md).
- **Windows** can use a WSL environment that meets those requirements.
- **macOS and other systems** can use a compatible Linux VM or remote Linux host. Run the checks and the experiment there.

For the [full launcher](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/controller-operations.md), the evaluator holds the validation and test decks and both probe files. Check for `started: false` and `sealed_permissions_and_hashes_checked: 4` before starting billable work. Building the PDFs also requires XeLaTeX.

</details>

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
