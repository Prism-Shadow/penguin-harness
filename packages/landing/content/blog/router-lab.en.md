---
title: "AutoResearch with PenguinHarness: Fine-tuning a model router"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We asked an agent to fine-tune Qwen3.5-0.8B with LoRA to choose between hy4 and hy4-flash. Follow the data from six question banks through training, two rounds of agent-led experiments and a test on unseen questions."
---

This article shows how to use PenguinHarness 0.2.22 to run a fine-tuning experiment. We described the task in natural language. The agent prepared the data, designed and ran the fine-tuning experiments, evaluated the model on a held-out test set and analyzed the results.

We wanted to fine-tune Qwen3.5-0.8B to choose an answering model based on the difficulty of each question. For simple questions, the router could use hy4-flash with thinking disabled (No-Think, called Flash below) for an inexpensive direct answer. For harder questions, it could call the more capable hy4. Our goal was to lower inference costs while keeping accuracy close to that of using hy4 for every question.

We used DeepSeek-V4.1-Flash-1017 as the agent’s base model and gave it the following task.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Fine-tuning request">
Use LoRA to fine-tune Qwen3.5-0.8B as a router that reads each question and decides whether hy4-flash (No-Think) or hy4 should answer it. Aim to reduce total inference costs while keeping accuracy as close as possible to using hy4 for every question.
Find suitable open datasets on Hugging Face, prepare the data, design the fine-tuning procedure and fine-tune the model.
Once fine-tuning is complete, compare the results on the test set and provide a detailed experiment report.
</figure>

## 1. Building the dataset

### 1.1 Dataset selection

The agent used 1,500 questions from six [public datasets](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md#sources) on Hugging Face, drawing on SuperGPQA, WebInstruct, Big-Math, MMLU-Pro, MATH-500 and AIME 2025.

The questions cover mathematics, natural sciences, social sciences and the humanities. Each has a reference answer, so the agent can grade the models’ responses automatically.

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>Figure 1. Question counts and shares by source. Select a segment or dataset name to compare the models’ first-attempt accuracy on that source.</figcaption></figure>

### 1.2 Difficulty labels

The original datasets provide questions and reference answers. The router also needs a difficulty label for each question.

The agent used the fraction of attempts that hy4-flash got wrong to measure difficulty. The dataset contains three independent attempts by hy4-flash and one by hy4 per question, for a total of 6,000 responses.

The four possible error rates across the three hy4-flash attempts give the following distribution of labels for all 1,500 questions.

| hy4-flash errors | Difficulty | Questions |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

Consider this question from MATH-500.

> Define a ★ b = 9a + 2b − ab + 5. Find the value of 5 ★ 1.

The three answers from hy4-flash were 47, 37 and 37. Only the first was correct, so the question received a difficulty label of 2 ÷ 3 ≈ 0.67.

### 1.3 Dataset splits

The agent grouped the 1,500 questions by source, the number of correct hy4-flash attempts and whether hy4 answered correctly. Sampling about 20% of each group yielded a held-out test set of 300 questions.

Of the remaining 1,200 questions, 200 had four incorrect answers. Switching models could not recover a correct answer on those questions, so the agent excluded them from training and validation. The test set retained questions that both models missed.

The agent split the remaining 1,000 questions 80% for training and 20% for validation.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure accuracy and answer cost after routing |

## 2. Experiment design

### 2.1 Fine-tuning objective

As requested, the agent used LoRA to fine-tune Qwen3.5-0.8B to predict how often hy4-flash would get a question wrong.

Each training example used the question as input and its difficulty label as the target output.

| Field | Content |
| :--- | :--- |
| Instruction | Rate how likely a small fast model is to answer this question wrong. Reply with one number between 0 and 1. |
| Input | If a ★ b = 9a + 2b − ab + 5, what is the value of 5 ★ 1? |
| Target output | 0.67 |

### 2.2 Difficulty scores and routing

Given a new question, the router assigns probabilities to four difficulty labels (0.00, 0.33, 0.67 and 1.00). The [scoring code](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py) takes the probability-weighted average of the four labels to produce a continuous score from 0 to 1. Higher scores mean the router expects hy4-flash to make more mistakes.

The **routing threshold** sets the highest difficulty score a question can have and still go to hy4-flash. The agent determines its value after training and checkpoint selection.

- At or below the threshold, hy4-flash answers.
- Above the threshold, hy4 answers.

Raising the threshold sends more questions to hy4-flash. This usually reduces the bill but can lower accuracy.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. The router scores each question from its text. All questions share a single threshold.</figcaption></figure>

### 2.3 Choosing a checkpoint and a routing threshold

The training program saves checkpoints at regular intervals.

Once training finishes, the agent scores the 200 validation questions with each checkpoint and keeps the one with the highest validation AUC. AUC measures how well the router ranks questions by difficulty. Take a random pair of questions, one that hy4-flash missed on its first attempt and one it got right. The more often the router gives the missed question a higher score, the higher its AUC.

**Only after selecting a checkpoint does the agent choose a threshold on the validation set.** The evaluator compares accuracy and answer cost at different thresholds. We allow validation accuracy to drop by at most one percentage point relative to using hy4 throughout. The evaluator picks the lowest-cost threshold that meets this requirement.

### 2.4 Offline evaluation

The dataset already contains both models’ answers, grades and costs. For each threshold, the evaluator looks up the chosen model’s recorded attempt on each question and adds up correct answers and costs. This lets it compare policies without calling the answering models again.

Three independent attempts by hy4-flash gave us an estimate of its error rate for labeling. In use, only one model answers each question once. To match that setting, the evaluator always uses the selected model’s **first attempt**.

## 3. Fine-tuning and results

### 3.1 Training configuration

The agent ran the fine-tuning job with the LlamaFactory plugin in PenguinHarness. This section follows the published [s-lora16 configuration](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml) from training through evaluation.

The original Qwen3.5-0.8B weights stayed frozen. Only the LoRA parameters changed.

| Parameter | Value |
| :--- | :--- |
| Base model | Qwen3.5-0.8B |
| Fine-tuning method | LoRA |
| LoRA rank | 16 |
| LoRA alpha | 32 |
| LoRA dropout | 0.05 |
| Learning rate | 1e-4 |
| Learning rate schedule | Cosine |
| Epochs | 3 |
| Batch size | 2 |
| Gradient accumulation steps | 8 |
| Maximum sequence length | 2,048 tokens |

<figure class="post-figure" data-figure="training-config">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-en.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="The Started training router-lora-1 link appears at the bottom of the confirmed checklist" />
<figcaption>Figure 3. The training configuration in the workbench. Figures 3 and 4 show router-lora-1, a rerun with the same settings. The evaluation numbers in this section come from the published s-lora16 run.</figcaption>
</figure>

### 3.2 Training and checkpoint selection

Each batch contained two questions. Accumulating gradients over eight batches gave 16 questions per update. With 800 training questions, that meant 50 updates per epoch and 150 steps over three epochs. The trainer evaluated the model and saved a checkpoint every 25 steps, for six checkpoints in total.

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />
<figcaption>Figure 4. Training and validation loss in the workbench. Validation loss briefly rose at step 75 before falling again.</figcaption>
</figure>

Of the [six s-lora16 checkpoints](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json), step 125 had the highest validation AUC. At step 150, validation loss was slightly lower, but AUC had also fallen. The agent kept the **checkpoint at step 125**.

### 3.3 Selecting the threshold on the validation set

With the checkpoint fixed at step 125, the agent had one decision left before testing. It used the scores from that checkpoint on all 200 validation questions to select a single routing threshold.

Consider this question from the validation set.

> Eight people sit around a round table. Three specific people must sit together. How many seating arrangements are possible if rotations count as the same arrangement?

The router gave it a **difficulty score of 0.1823**. Raising the threshold from 0.15 to 0.20 switches this question from hy4 to hy4-flash. Both got 720 on their first attempt, at a cost of about CNY 0.013 and CNY 0.00013 respectively.

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>Figure 5. Label probabilities and difficulty score for the seating question. Switch thresholds to see which model answers and how much it costs.</figcaption></figure>

Using hy4 for all 200 validation questions gave 172 correct answers (86.0%) for CNY 8.27. The one-point allowance in section 2.3 set the minimum at 85.0%, or **170 correct answers**.

The [evaluator](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/evaluate.py) tested 219 candidate thresholds drawn from the validation scores and a fixed grid spaced 0.05 apart.

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><figcaption>Figure 6. Select a threshold in the table to locate it among the 219 candidates. The dashed line marks 170 correct answers. The leftmost point on or above that line has the lowest qualifying cost.</figcaption></figure>

At 0.192046, hy4-flash answered 58 questions and hy4 answered 142. Together they got 170 right for CNY 6.43. Raising the threshold to 0.20 saved another CNY 0.35 but left only 166 correct answers.

**The threshold of 0.192046 had the lowest cost among all candidates that met the accuracy requirement.**

### 3.4 Test results

The agent evaluated three policies on 300 held-out questions. The checkpoint at step 125 and the threshold of 0.192046 stayed fixed throughout testing.

| Policy | Correct | Acc. | CNY | Saved |
| :--- | ---: | ---: | ---: | ---: |
| Flash | 182 | 60.7% | 0.04 | 99.7% |
| hy4 | 217 | 72.3% | 14.76 | — |
| **Router** | **212** | **70.7%** | **12.20** | **17.4%** |

Savings are relative to using hy4 throughout. Costs cover the answering models only. They exclude data labeling, fine-tuning and router inference.

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 7. Accuracy and answer cost for three policies on the same 300 test questions.</figcaption></figure>

The router sent 88 questions to hy4-flash and the remaining 212 to hy4.

| Model | Assigned | Correct | Accuracy |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| Total | 300 | 212 | 70.7% |

The router identified a subset of questions that hy4-flash handled particularly well. It got 76.1% of its 88 assigned questions right, compared with 60.7% across the full test set.

Compared with using hy4 throughout, **routing cut the bill from CNY 14.76 to CNY 12.20, saving 17.4% at the cost of five fewer correct answers**. The accuracy drop of about 1.7 percentage points exceeded the one-point allowance used to select the threshold on validation.

WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 questions to hy4-flash saved CNY 1.55 there. On Big-Math, switching 36 saved just CNY 0.36. Savings depend on which calls the router replaces.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to Flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

## 4. Case studies

### 4.1 Comparing configurations and choosing a model

The [14 training runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md) included nine LoRA runs and five full fine-tunes. Each run used validation to choose its own checkpoint and threshold before evaluation on the same test set.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 9. The blue line connects the five runs on the Pareto frontier. For every gray point, at least one blue point costs less and answers more questions correctly. Select a point to inspect the run.</figcaption></figure>

With a budget of CNY 12 for all 300 questions, `base-1` got the most answers right in Figure 9, scoring 216 for CNY 11.80. The cheapest run to get one more answer right was `b1-lora16` at CNY 14.16.

Compare `b1-l64-lr5e5` and `b1-l64-lr5e5-e5`. Both predicted whether Flash made at least one mistake. They shared a rank of 64 and a learning rate of 5e-5. Increasing training from three to five epochs raised validation AUC from 0.736 to 0.741. On the test set, the five-epoch router sent 107 questions to Flash, 35 more than the three-epoch router. Savings rose from 10.2% to 20.9% at the cost of three fewer correct answers.

**Retraining the same configuration in the workbench**

Retraining the s-lora16 configuration from section 3 can change the validation scores and, in turn, the selected checkpoint and threshold. In the agent’s report below, the workbench run (left) sent 226 questions to hy4, up from 212 in the published run (right). It got three more questions right and saved 10.65% of the answer cost.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The English workbench run selected checkpoint 150 and the published s-lora16 run selected checkpoint 125" />

In the workbench rerun from Figure 3, the agent also tried two other learning rates.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The baseline learning rate of 1e-4 gave a lower validation loss than either 5e-5 or 2e-4" />

In the run shown here, the agent suspected the learning rate was too high. It halved the rate from 1e-4 to 5e-5. When that failed to improve validation loss, it tried 2e-4. Both runs had higher minimum losses (0.1684 and 0.1687) than the original (0.1647), so the agent kept the original setting.

**How the agent chose between three runs**

In an [earlier autonomous experiment](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2), we asked a PenguinHarness agent to train a router on the existing dataset, improve it on validation, then test it, deploy it and report the savings. Using DeepSeek V4.1 Flash and the original Router Lab plugin, the agent took about 26 minutes from the request to the report, with no human intervention along the way.

The baseline predicted whether Flash made any mistakes in three attempts. It used LoRA rank 64 and a learning rate of 5e-5. The agent spotted signs of overfitting. Training loss had fallen to 0.0006 while validation loss rose to 0.487. It halved the learning rate to 2.5e-5, then tried the four difficulty labels in the next round.

The rule at the time ranked runs by validation accuracy, then by savings. All three got 170 validation questions right (85%), so cost decided the outcome.

| Training run | Val. AUC | Savings |
| :--- | ---: | ---: |
| Baseline | 0.720 | 24.9% |
| Half rate | 0.730 | 22.1% |
| Four labels | 0.726 | 28.7% |

The agent kept the four-label model and evaluated it once on the test set. Accuracy was 69.3%, three percentage points below using hy4 for every question. Savings were 24.4%.

Within a run, validation AUC determined which checkpoint to keep. Across runs, accuracy and cost took priority. That explains why the checkpoint with the highest AUC (0.730) did not win the comparison.

### 4.2 How an accuracy requirement changes the threshold

Return to the published `s-lora16` model from section 3. Keep the weights fixed and vary the minimum number of correct validation answers. Figure 10 finds the cheapest qualifying threshold and shows how the same threshold performs on test.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>Figure 10. Set the minimum with the upper slider. Press Play or drag the lower slider to explore 219 thresholds. The dashed line marks the minimum and the blue dot marks the current policy. Only validation results determine the recommendation.</figcaption></figure>

Lowering the minimum from 170 to 166 moves the threshold from 0.192046 to 0.212763. Both policies happened to get 212 test answers right, yet the bill fell from CNY 12.20 to CNY 10.91. We could only see that coincidence after testing. The threshold search used validation questions alone.

The leftmost point looks almost free. Flash answered all 200 validation questions, got 144 right and cost **CNY 0.0267**. It averaged just 75 output tokens per question. Including reasoning, hy4 averaged 4,516. At the time of the experiment, a million output tokens cost CNY 1 for Flash and CNY 9 for hy4.

### 4.3 When Flash earned credit and hy4 did not

On 26 of the 300 test questions, only Flash got credit on its first attempt. In 12 of those cases, the [response logs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) show that hy4 hit its limit of 16,384 output tokens.

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 11. Choose a cell to compare bills for the same set of questions. The upper right cell contains the 26 where only Flash earned credit.</figcaption></figure>

**An unfinished answer.** A tic-tac-toe question asked for the probability of winning after opening in the center. Flash used 49 output tokens and gave 0, the answer accepted by the dataset. At 16,384 tokens, hy4 still had no final answer. The record establishes only that it ran out of room.

**An exact-match grading rule.** A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. Flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. The short-answer grader gave credit only to Flash.

Both questions were among the 88 that the router assigned to Flash. Compared with always using hy4, six answers went from wrong to right and eleven from right to wrong, a net loss of five.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 12. Each square represents one question sent to Flash. Select “Last 7” to see the seven closest to the threshold. Only hy4 earned credit on five of them.</figcaption></figure>

## 5. What we learned

This experiment showed what PenguinHarness can do with AutoResearch for model fine-tuning. We described the task and evaluation criteria in plain language. The agent then prepared the data, designed and ran the fine-tuning experiment, evaluated the model on the test set and analyzed the results on its own.

In the autonomous experiment in section 4.1, we sent the agent a single message. It fine-tuned Qwen3.5-0.8B with LoRA, then used validation results to adjust the learning rate and later the training target. It compared all three runs, selected a model, tested it and deployed it. **About 26 minutes elapsed between our request and the final report, with no further input from us.**

The [experiment repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab) includes the data, training configurations, predictions and evaluation scripts. The [English lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf) covers retraining the reference model in the PenguinHarness workbench.
