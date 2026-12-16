---
title: "AutoResearch with PenguinHarness: Fine-tuning a model router"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We asked an agent to fine-tune Qwen3.5-0.8B with LoRA to choose between hy4 and hy4-flash. Follow the data from six question banks through training, two rounds of agent-led experiments and a test on unseen questions."
---

This article shows how to use PenguinHarness 0.2.22 to run a fine-tuning experiment. We described the task in natural language. The agent prepared the data, designed and ran the fine-tuning experiments, evaluated the model on a held-out test set and analyzed the results.

We wanted to fine-tune Qwen3.5-0.8B to choose an answering model based on the difficulty of each question. For simple questions, the router could use hy4-flash with thinking disabled (No-Think, called Flash below) for an inexpensive direct answer. For harder questions, it could call the more capable hy4. Our goal was to lower inference costs while keeping accuracy close to that of using hy4 for every question.

DeepSeek-V4.1-Flash-1017 powered the agent. We gave it the following task.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Task brief (reconstructed)">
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

The experiment used three separate sets of questions.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure accuracy and inference cost |

The test set was a stratified sample of all 1,500 questions. We grouped them by source, the number of correct hy4-flash attempts and whether hy4 answered correctly. Drawing about 20% from each group gave us 300 test questions.

Of the remaining 1,200 questions, 200 had four incorrect answers. The records showed no benefit from switching models on these questions, so they were excluded from training and validation. The remaining 1,000 questions were split 80% for training and 20% for validation.

## 2. Fine-tuning and evaluation

### 2.1 What should the router predict?

The same answers support several training targets. For the example above, the model could learn to predict the fraction of mistakes (`0.67`), the number of mistakes (`2`), or whether Flash made any mistakes at all. The last option makes training a binary classification task. It also gives the same label to a question Flash missed once and one it missed three times.

We compared these targets with LlamaFactory. The published [s-lora16 configuration](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml) illustrates the training and evaluation process. It takes the question as input and learns to output one of the four difficulty labels.

### 2.2 Configuring a run and testing changes

In the PenguinHarness LlamaFactory workbench, the agent can prepare the data, generate a configuration and start training. The screenshots show a run named `router-lora-1` that retrained the published configuration.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-en.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="The Started training router-lora-1 link appears at the bottom of the confirmed checklist" />

We froze the original Qwen3.5-0.8B weights and trained only the LoRA parameters, with rank 16, alpha 32, dropout 0.05 and a learning rate of 1e-4. The GPU processed two questions at a time, accumulating gradients over eight batches per update. That gave us 50 updates per epoch on 800 questions, or 150 steps over three epochs.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />

Validation ran every 25 steps. Validation loss rose briefly at step 75 before falling again. Stopping on that one reading would have ended training early. With a full curve available, the agent can change just the learning rate and see how the next run compares.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The baseline learning rate of 1e-4 gave a lower validation loss than either 5e-5 or 2e-4" />

In the run shown here, the agent suspected the learning rate was too high. It halved the rate from 1e-4 to 5e-5. When that failed to improve validation loss, it tried 2e-4. Both runs had higher minimum losses (0.1684 and 0.1687) than the original (0.1647), so the agent kept the original setting.

### 2.3 Scoring new questions and selecting a checkpoint

Consider a validation question. Eight people sit around a round table. Three specific people must sit together. If rotations count as the same arrangement, how many arrangements are there?

Flash got it right three times, so the recorded label was 0.00. Given only the question, the router assigned probabilities of about 71.9%, 11.0%, 7.6% and 9.5% to the four labels in ascending order. Choosing the most likely label would give this question the same 0.00 as many others. To distinguish them, the [scoring script](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py) takes a probability-weighted average of the four values. This question received a **predicted score of 0.182309**.

Validation AUC measures how well the router ranks questions. Pick one question Flash missed on its first attempt and one it answered correctly. How often does the router give the missed question a higher score? Of six checkpoints in the published `s-lora16` run, step 125 ranked highest by this measure.

### 2.4 Choosing a threshold on validation

Each question gets its own **difficulty score**. All questions share one **routing threshold**. Scores at or below the threshold go to Flash, and higher scores go to hy4. At a threshold of 0.15, the seating question goes to hy4 because its score is about 0.18. Raise the threshold to 0.20 and it goes to Flash. Both models answered 720 on the first try. Those answers cost about CNY 0.013 and CNY 0.00013 respectively.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. Flash gets questions at or below the threshold. Raising it sends more questions to Flash without retraining the router.</figcaption></figure>

A question switches to Flash as soon as the threshold reaches its score. We therefore tried each validation score as a threshold. We also tried thresholds from 0 to 1 at intervals of 0.05, giving us 219 distinct values in total.

We already had both models’ answers. For each threshold, the evaluator looked up the chosen model’s first attempt by question ID and added up correct answers and costs. We could compare all 219 policies without asking either model to answer again.

Using hy4 throughout gave us 172 correct answers on 200 validation questions. We allowed a drop of one percentage point, which meant getting at least 170 right. The cheapest qualifying threshold was **0.192046**, with 170 correct answers for CNY 6.43.

## 3. Results

### 3.1 Accuracy and cost on the test set

With the model and threshold fixed, `s-lora16` got 212 of 300 test questions right (70.7%). Compared with sending everything to hy4, **answer costs fell from CNY 14.76 to CNY 12.20, a 17.4% saving, with five fewer correct answers**. These figures cover the answering models only. Data collection, training and running the router cost extra.

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 3. First attempts under three policies. We allowed a one-point drop on validation. The actual drop on test was about 1.7 percentage points.</figcaption></figure>

Flash answered 67 of its 88 questions correctly. The other 212 went to hy4, which got 145 right. WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 WebInstruct questions saved CNY 1.55, while switching 36 Big-Math questions saved only CNY 0.36. The cost of the calls we replaced mattered more than the count alone.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 4. Questions sent to Flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

### 3.2 Comparing training configurations

The [14 training runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md) included nine LoRA runs and five full fine-tunes. Each run used validation to choose its own checkpoint and threshold before evaluation on the same test set.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 5. Select a point or use the menu to inspect a run. Cheaper runs are farther left. Runs with more correct answers are higher up.</figcaption></figure>

Compare `b1-l64-lr5e5` and `b1-l64-lr5e5-e5`. Both predicted whether Flash made at least one mistake. They shared a rank of 64 and a learning rate of 5e-5. Increasing training from three to five epochs raised validation AUC from 0.736 to 0.741. On the test set, the five-epoch router sent 107 questions to Flash, 35 more than the three-epoch router. Savings rose from 10.2% to 20.9% at the cost of three fewer correct answers.

Even retraining the same configuration can change which checkpoint and threshold the evaluator selects. In the agent’s report below, the workbench run (left) sent 226 questions to hy4, up from 212 in the published run (right). It got three more questions right and saved 10.65% of the answer cost.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The English workbench run selected checkpoint 150 and the published s-lora16 run selected checkpoint 125" />

## 4. Case studies

### 4.1 How the agent broke a three-way tie

In an [earlier autonomous experiment](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2), we asked a PenguinHarness agent to train a router on the existing dataset, improve it on validation, then test it, deploy it and report the savings. Using DeepSeek V4.1 Flash and the original Router Lab plugin, the agent took about 26 minutes from the request to the report, with no human intervention along the way.

The baseline used a binary target, LoRA rank 64 and a learning rate of 5e-5. The agent spotted signs of overfitting. Training loss had fallen to 0.0006 while validation loss rose to 0.487. It halved the learning rate to 2.5e-5, then tried the four difficulty labels in the next round.

The rule at the time ranked runs by validation accuracy, then by savings. All three got 170 validation questions right (85%), so cost decided the outcome.

| Training run | Val. AUC | Savings |
| :--- | ---: | ---: |
| Baseline | 0.720 | 24.9% |
| Half rate | 0.730 | 22.1% |
| Four labels | 0.726 | 28.7% |

The agent kept the four-label model and evaluated it once on the test set. Accuracy was 69.3%, three percentage points below using hy4 for every question. Savings were 24.4%.

Ranking by validation AUC first would have favored round 1. It did a better job of ranking questions that Flash missed, but it cost more for the same 170 correct answers.

### 4.2 How an accuracy requirement changes the threshold

Return to the published `s-lora16` model from section 3. Keep the weights fixed and vary the minimum number of correct validation answers. Figure 6 finds the cheapest qualifying threshold and shows how the same threshold performs on test.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>Figure 6. Set the minimum with the upper slider. Press Play or drag the lower slider to explore 219 thresholds. The dashed line marks the minimum and the blue dot marks the current policy. Only validation results determine the recommendation.</figcaption></figure>

Lowering the minimum from 170 to 166 moves the threshold from 0.192046 to 0.212763. Both policies happened to get 212 test answers right, yet the bill fell from CNY 12.20 to CNY 10.91. We could only see that coincidence after testing. The threshold search used validation questions alone.

The leftmost point looks almost free. Flash answered all 200 validation questions, got 144 right and cost **CNY 0.0267**. It averaged just 75 output tokens per question. Including reasoning, hy4 averaged 4,516. At the time of the experiment, a million output tokens cost CNY 1 for Flash and CNY 9 for hy4.

### 4.3 When Flash earned credit and hy4 did not

On 26 of the 300 test questions, only Flash got credit on its first attempt. In 12 of those cases, the [response logs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) show that hy4 hit its limit of 16,384 output tokens.

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 7. Choose a cell to compare bills for the same set of questions. The upper right cell contains the 26 where only Flash earned credit.</figcaption></figure>

**An unfinished answer.** A tic-tac-toe question asked for the probability of winning after opening in the center. Flash used 49 output tokens and gave 0, the answer accepted by the dataset. At 16,384 tokens, hy4 still had no final answer. The record establishes only that it ran out of room.

**An exact-match grading rule.** A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. Flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. The short-answer grader gave credit only to Flash.

Both questions were among the 88 that the router assigned to Flash. Compared with always using hy4, six answers went from wrong to right and eleven from right to wrong, a net loss of five.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 8. Each square represents one question sent to Flash. Select “Last 7” to see the seven closest to the threshold. Only hy4 earned credit on five of them.</figcaption></figure>

## 5. What we learned

In the AutoResearch run, the agent identified overfitting from the training curves, tried changes, compared validation results and took the selected model through testing and deployment. We had to specify what should take priority when accuracy, ranking quality and cost favored different runs.

Figure 7 suggests another experiment. Both models missed 57 questions. On those questions, even a perfect prediction that Flash would fail could earn no extra credit by switching to hy4. We could train the router to predict **when switching to hy4 turns a wrong answer into a right one**, then compare both targets under the same budget.

The [experiment repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab) includes the data, training configurations, predictions and evaluation scripts. The [English lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf) covers retraining the reference model in the PenguinHarness workbench.
