---
title: "An AutoResearch experiment in model fine-tuning with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We set a pass rate target and reviewed the data and plan. The agent fine-tuned Qwen3.5-0.8B with LoRA to route questions between hy4-flash and hy4, then measured the results on a held-out test set."
---

This article shows how to use PenguinHarness 0.2.22 to run an AutoResearch experiment in model fine-tuning. We described the task in plain language. The agent prepared the data, designed and ran the fine-tuning experiment, evaluated the model on a held-out test set and analyzed the results.

The task was to fine-tune Qwen3.5-0.8B to automatically choose which model should answer each question based on its difficulty. For simple questions, the less expensive hy4-flash (Flash) answers directly with thinking disabled. For complex questions, the router selects hy4, which has stronger reasoning capabilities and uses high reasoning effort. Our goal was to use model routing to lower inference costs while preserving as much answer accuracy as possible.

We used DeepSeek-V4.1-Flash-1017 as the agent’s base model. Here is a sample prompt.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Fine-tuning request">
Fine-tune Qwen3.5-0.8B with LoRA to choose between hy4-flash and hy4 from the question alone. Minimize answer costs while keeping the test pass rate within two percentage points of hy4 alone.
Find suitable open datasets on Hugging Face, prepare the data and design the fine-tuning plan. Show me the dataset and your plan. Wait for my confirmation before starting the run.
On the test set, compare pass rates and costs for hy4-flash alone, hy4 alone and routing. Analyze the results and write an experiment report.
</figure>

## 1. Building the dataset

### 1.1 Dataset selection

The agent selected 1,500 questions from [six public datasets](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md#sources) on Hugging Face — SuperGPQA, WebInstruct, Big-Math, MMLU-Pro, MATH-500 and AIME 2025. The questions cover mathematics, the natural sciences, the social sciences and the humanities.

Flash answered each question independently three times and hy4 answered it once. The agent recorded the answer, score and cost for [all 6,000 attempts](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl).

**Pass rates use the first attempt on each question.** Flash answered 905 of the 1,500 questions correctly (60.3%) and hy4 answered 1,092 correctly (72.8%).

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>Figure 1. Question counts and shares by dataset. Select a bar to compare both models’ pass rates on that dataset. Select it again to see overall rates.</figcaption></figure>

### 1.2 Difficulty labels

The agent labeled each question by the fraction of Flash’s three attempts that were incorrect.

| hy4-flash errors | Difficulty | Questions |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

Consider this question from MATH-500.

> Define a ★ b = 9a + 2b − ab + 5. Find the value of 5 ★ 1.

The correct answer is 47. Flash answered 47, 37 and 37. Two errors in three attempts gave the question a difficulty label of 0.67.

### 1.3 Dataset splits

The agent grouped questions by dataset, the number of correct Flash attempts and whether hy4 answered correctly. It sampled about 20% from each group for a test set of 300 questions.

Of the remaining 1,200 questions, 200 had four incorrect answers. The agent excluded those 200 and split the other 1,000 into training (80%) and validation (20%) sets. The test set retained questions both models missed on every attempt.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure pass rate and answer cost after routing |

<div class="callout callout-info">
<div class="callout-title">Review the dataset</div>
<p>Check the mix of questions, spot-check grades and difficulty labels, and look for overlap between splits. Here, also verify that the test set still includes questions with four incorrect answers.</p>
</div>

## 2. Experiment design

### 2.1 Fine-tuning objective

The agent paired each question with its difficulty label. Given just the question, the fine-tuned Qwen3.5-0.8B predicts how often Flash will answer incorrectly.

| Field | Content |
| :--- | :--- |
| Instruction | Rate how likely a small fast model is to answer this question wrong. Reply with one number between 0 and 1. |
| Input | If a ★ b = 9a + 2b − ab + 5, what is the value of 5 ★ 1? |
| Target output | 0.67 |

### 2.2 Difficulty scores and routing

The router assigns a probability to each label (0.00, 0.33, 0.67 and 1.00). Their [probability-weighted average](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py) gives a difficulty score between 0 and 1. A higher score indicates a greater risk of a Flash error.

The **routing threshold** is the highest difficulty score a question can have and still go to Flash. The agent sets it on the validation set after fine-tuning and checkpoint selection.

- At or below the threshold, hy4-flash answers.
- Above the threshold, hy4 answers.

A higher threshold sends more questions to Flash. That usually lowers costs and can reduce the pass rate.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. The router scores each question from its text. All questions share a single threshold.</figcaption></figure>

### 2.3 Fine-tuning settings

The agent used the LlamaFactory plugin in PenguinHarness to prepare the training configuration. The published [s-lora16](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml) run kept the original Qwen3.5-0.8B weights frozen and updated only the LoRA parameters.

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

### 2.4 Evaluation plan

<div style="--md-table-prose-min:0">

| Metric | Purpose |
| :--- | :--- |
| Loss | Compare training and validation loss to check for convergence and overfitting |
| Validation AUC | Measure how well the router ranks questions by difficulty and select a checkpoint |
| Pass rate | Compare the fraction of questions answered correctly by hy4 alone, Flash alone and routing |
| Cost savings | Calculate answer costs and the percentage saved relative to hy4 alone |

</div>

The agent selects the checkpoint and threshold on the validation set and fixes both before evaluating the test set.

<div class="callout callout-info">
<div class="callout-title">Confirm the fine-tuning plan</div>
<p>Check that the training objective and evaluation metrics match your goal. Review the learning rate, number of epochs and LoRA settings. If the GPU and estimated runtime fit your budget, click “Confirm and start training.”</p>
</div>

<figure class="post-figure" data-figure="training-config">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-en.webp" width="860" height="1000" style="aspect-ratio:860/1000;width:min(100%,540px)" loading="lazy" alt="The agent’s run checklist with the model, dataset, LoRA settings, GPU and estimated time" />
<figcaption>Figure 3. The agent’s run checklist. Figures 3 and 4 show router-lora-1, a workbench rerun. Section 3 reports the evaluation results of the published s-lora16 run.</figcaption>
</figure>

## 3. Fine-tuning and results

### 3.1 Fine-tuning

Once we approved the plan, the agent started fine-tuning on 800 questions. Each update used eight batches of two questions, or 16 questions per step. Three epochs of 50 steps each gave 150 steps in total.

Every 25 steps, the training program measured loss on the 200 validation questions and saved a checkpoint, for six checkpoints in total.

In Figure 4, training loss trends downward. Validation loss rises briefly at step 75 and then resumes its decline.

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />
<figcaption>Figure 4. Training and validation loss in the workbench.</figcaption>
</figure>

### 3.2 Checkpoint selection

The agent scored the 200 validation questions with each of six checkpoints. Validation AUC measures how well the router ranks questions by difficulty. Take two questions at random, one Flash missed on its first try and one it got right. The more often the router ranks the missed question as harder, the higher its AUC.

The agent chose **step 125**, which had the highest validation AUC in the [checkpoint log](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json) (0.6975). Recalculating from the published per-question predictions gives a [validation AUC of 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json). Figure 9 uses the recalculated value.

### 3.3 Routing threshold selection

The agent used the step-125 scores for all 200 validation questions to **evaluate thresholds offline**. For each threshold, the evaluator looked up the first recorded score and cost for the model selected on each question. This required no new calls to either answering model.

Consider this question from the validation set.

> Eight people sit around a round table. Three specific people must sit together. How many seating arrangements are possible if rotations count as the same arrangement?

The router gave it a **difficulty score of 0.1823**. Raising the threshold from 0.15 to 0.20 switches this question from hy4 to hy4-flash. Both got 720 on their first attempt, at a cost of about CNY 0.013 and CNY 0.00013 respectively.

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>Figure 5. Label probabilities and difficulty score for the seating question. Switch thresholds to see which model answers and how much it costs.</figcaption></figure>

On the validation set, hy4 alone answered 172 of 200 questions correctly (86.0%) for CNY 8.27. The [experiment settings](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/tables.py#L31) allow a drop of one percentage point in the validation pass rate. Routing must therefore get **at least 170 correct (85.0%)**.

The agent combined the validation scores with values spaced 0.05 apart from 0 to 1. After removing duplicates, the [evaluator](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/evaluate.py) calculated the cost and number correct for each of the 219 candidate thresholds.

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 6. Switch thresholds to move the blue point. The dashed line marks 170 correct answers.</figcaption></figure>

**The cheapest threshold that met the target was 0.192046.** Flash handled 58 questions and hy4 handled 142. Together they got 170 right for CNY 6.43. At 0.20, cost fell to CNY 6.08 and the correct count dropped to 166.

### 3.4 Test results

The agent fixed the checkpoint at step 125 and the threshold at 0.192046, then compared three policies on the 300 test questions.

| Policy | Correct | Pass rate | CNY | Saved |
| :--- | ---: | ---: | ---: | ---: |
| Flash | 182 | 60.7% | 0.04 | 99.7% |
| hy4 | 217 | 72.3% | 14.76 | — |
| **Router** | **212** | **70.7%** | **12.20** | **17.4%** |

Savings are relative to the cost of answering every question with hy4. Labeling, fine-tuning and running the router are separate costs.

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 7. Pass rate and answer cost for three policies on the same 300 test questions.</figcaption></figure>

The router sent 88 questions to Flash and 212 to hy4.

| Model | Assigned | Correct | Pass rate |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| Total | 300 | 212 | 70.7% |

Flash answered 67 of its 88 assigned questions correctly, a pass rate of 76.1% compared with 60.7% across all 300 questions.

WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 WebInstruct questions to Flash saved CNY 1.55. Switching 36 Big-Math questions saved CNY 0.36.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to Flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">Check the results against the goal</div>
<p>Routing gave five fewer correct answers than hy4 alone. The test pass rate fell by about 1.7 percentage points, within the two-point limit in the prompt. Answer costs fell from CNY 14.76 to CNY 12.20, a saving of 17.4%.</p>
</div>

### 3.5 Comparing fine-tuning configurations

The [14 published runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md) include nine LoRA runs, among them `s-lora16`, and five full fine-tunes. Each run used validation to select its checkpoint and threshold before evaluation on the same 300 test questions.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 9. The blue line connects the five runs on the Pareto frontier. For every gray point, at least one blue point costs less and answers more questions correctly. Hover over a point to see its cost and score. Select it to inspect the run.</figcaption></figure>

With a budget of CNY 12 for all 300 questions, `base-1` got the most answers right, scoring 216 for CNY 11.80. The cheapest run to get one more answer right was `b1-lora16` at CNY 14.16.

Two runs used LoRA rank 64 and a learning rate of 5e-5 to predict whether Flash would make at least one error in three attempts. Increasing training from three to five epochs raised validation AUC from 0.736 to 0.741. The five-epoch router sent 35 more test questions to Flash. Savings rose from 10.2% to 20.9% and the number correct fell by three.

## 4. Case studies

### 4.1 How the agent adjusted the fine-tuning plan

In a [separate experiment](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2), the agent ran three rounds of fine-tuning. It started with five epochs of LoRA at rank 64 and a learning rate of 5e-5. The model predicted whether Flash would make at least one mistake in three attempts.

In the first round, training loss fell to 0.0006 while validation loss rose to 0.487, a sign of overfitting.

The agent halved the learning rate in round two. Validation AUC rose from 0.720 to 0.730. The number of correct answers stayed the same and savings fell from 24.9% to 22.1%.

In round three, the agent switched the prediction target to the four difficulty labels in section 1.2.

| Run | Change | Val. AUC | Val. correct | Val. savings |
| :--- | :--- | ---: | ---: | ---: |
| 1 | Baseline | 0.720 | 170/200 | 24.9% |
| 2 | Learning rate of 2.5e-5 | 0.730 | 170/200 | 22.1% |
| 3 | Four difficulty labels | 0.726 | 170/200 | **28.7%** |

The agent used validation AUC to pick a checkpoint within each round. Across rounds, it compared validation pass rates and broke ties on cost. All three runs got 170 questions right, so **the agent kept the least expensive model, from round three**.

The agent evaluated the third model on the test set and deployed it. Its pass rate was 69.3%, three percentage points below hy4 alone, with 24.4% lower answer costs.

We sent a single message and received the report for all three rounds about 26 minutes later.

### 4.2 Where the two models earned different scores

On the 300 test questions, hy4 got 217 right and Flash got 182 right. **On 61 questions, only hy4 was correct. On 26 others, only Flash was correct.**

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 10. Rows show the first attempt by Flash and columns show the first attempt by hy4. Select a cell to compare what the two models cost on those questions.</figcaption></figure>

On the 156 questions both models got right, hy4 cost CNY 3.48 and Flash cost CNY 0.03. On the 57 both missed, hy4 cost CNY 5.59 and Flash cost less than CNY 0.01. Switching to Flash would leave the score unchanged on **213 questions (71%)**.

The [response logs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) show how output length and formatting affected two of the 26 questions that only Flash got right.

- **Truncated responses.** On 12 questions, hy4 reached the limit of 16,384 output tokens. One question asked for the probability of winning a game of tic-tac-toe after opening in the center. Flash used 49 tokens to give the accepted answer, 0. The hy4 response ended before it gave a final answer.
- **Answer format.** A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. Flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. Only Flash passed the short-answer check.

The [oracle baseline](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md) uses the recorded outcomes to assign Flash the 182 questions it got right. Of the remaining 118, hy4 got 61 right. That gives **243 correct (81.0%)** for CNY 8.47, a saving of 42.6%. At routing time, the model sees only the question.

### 4.3 How the pass rate target affects routing

We can change the validation pass rate target and have the agent select a new threshold without retraining. Using hy4 alone gives 172 correct validation answers. Allowing a drop of one percentage point sets the minimum at 170 correct. Allowing three points lowers it to 166.

Figure 11 uses `s-lora16` from section 3. Each row applies the cheapest threshold that meets the validation target to the same 300 test questions.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>Figure 11. Select a row to inspect its routing decisions. The upper slider changes the minimum number of correct validation answers. The lower slider lets you explore all 219 candidate thresholds.</figcaption></figure>

**Highest validation pass rate.** The best rate was 86.5% (173/200). The least expensive threshold at that rate was 0.184456. It sent 80 test questions to Flash and matched hy4 alone at 217 correct, saving 14.8%.

**Lowest cost.** At 0.515833, every question went to Flash. The leftmost point sits close to zero because all 200 validation answers cost just CNY 0.0267. On the 300 test questions, Flash got 182 right for CNY 0.0428. Flash cost CNY 1 per million output tokens compared with CNY 9 for hy4. Flash averaged about 82 output tokens per test question and hy4 averaged 5,387 including reasoning.

**Allowing a one-point drop in validation pass rate.** The threshold of 0.192046 from section 3 sent 88 test questions to Flash, eight more than at 0.184456. The bill fell from CNY 12.57 to CNY 12.20 and the correct count fell from 217 to 212.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 12. The 88 questions sent to Flash, ordered by increasing difficulty score. Each square shows how the score changed relative to using hy4 throughout.</figcaption></figure>

Of those 88 questions, both models got 61 right and 10 wrong. Switching to Flash gained six correct answers and lost 11, a net loss of five.

In order of increasing difficulty score, gains and losses canceled out over the first 81 questions. Of the seven closest to the threshold, five were answered correctly by hy4 alone. Switching models made no difference on the other two.

Lowering the validation minimum from 170 to 166 correct gave a threshold of 0.212763. On this test set, the router still got 212 right and the bill fell from CNY 12.20 to CNY 10.91.

## 5. What we learned

In this AutoResearch experiment, we described the task in plain language, set the pass rate and cost targets, reviewed the dataset, approved the fine-tuning plan and checked the test results against those targets.

The PenguinHarness agent selected and labeled the data, designed and ran the fine-tuning experiment, and analyzed the results. Across multiple runs, it also adjusted the learning rate and prediction target based on validation results.

## Appendix. Running an AutoResearch experiment in PenguinHarness

The experiment in section 4.1 used the [Router Lab plugin and its bundled dataset](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/c021ba236acba050068dee4cb00171d93c5f7258/plugins/router-lab/README.md#how-the-agent-runs-the-loop). Here we use the released LlamaFactory plugin and the same questions to let the agent refine its fine-tuning plan based on validation results. The repository includes both models’ answers, so evaluation requires no further calls to either one.

### Step 1. Set up the agent

In the [PenguinHarness desktop app](https://penguin.ooo/download), enter your API key in the model library and select the agent’s model. We used DeepSeek V4.1 Flash.

Under **Agents**, create an agent manually and select a Linux machine with an NVIDIA GPU. For a remote GPU, add the server over SSH in the machine manager first.

Download the [LlamaFactory plugin](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) as a `.tgz` file. On the **Plugins** page, select the same machine, choose **Import plugin → File**, and install the plugin on the new agent.

<figure class="post-figure" data-figure="agent-plugin">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-en.webp" width="896" height="716" style="aspect-ratio:896/716;width:min(100%,448px)" loading="lazy" alt="LlamaFactory installed on the LlamaFactory Lab agent on my-gpu-server" />
<figcaption>Figure 13. Check the server and agent names on the installation screen.</figcaption>
</figure>

### Step 2. Send the fine-tuning request

Start a new chat with the agent, choose an empty folder as the workspace and send this message.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Run the experiment on the published dataset">
Fine-tune Qwen3.5-0.8B with LoRA to route questions between hy4-flash with thinking disabled and hy4 with its default reasoning mode based on the question alone. Use the data splits, recorded answers and evaluator at https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab
Show me the data splits, sample labels and s-lora16 settings. Wait for my confirmation before starting the first run. Use the loss curves and validation results to decide whether to run one or two more experiments. Change one thing per run and record the reason and outcome.
Use only the validation set to choose the model and threshold. Select the cheapest option whose validation pass rate is at most one percentage point below hy4 alone. Evaluate it once on the 300 test questions. Report each run’s validation results and explain your choice. Compare pass rates and costs for hy4 alone, hy4-flash alone and routing. Check that the test pass rate is within two percentage points of hy4 alone.
</figure>

Use the checks in sections 1 and 2 to review the dataset and approve the plan. Click “Confirm and start training” and open the task link to see progress and loss curves.

### Step 3. Read the experiment report

Check each change against the validation results. In figure 14, both learning rates the agent tried gave higher validation loss than the original 1e-4, so the agent kept 1e-4.

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The workbench explains two learning rate changes. The initial rate of 1e-4 gave the lowest validation loss." />
<figcaption>Figure 14. The RSI self-evolution task records each learning rate, the best validation loss and the rationale for the next run.</figcaption>
</figure>

Compare the test pass rate with the target in the prompt and check the savings. In figure 15, the retrained router sent more questions to hy4, raising the test pass rate and reducing savings.

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The agent compares the router-lora-1 rerun with the published s-lora16 checkpoint, threshold, test pass rate and savings." />
<figcaption>Figure 15. The agent’s report compares the workbench rerun with the published results from section 3.</figcaption>
</figure>

To retrain `s-lora16` with the fixed settings from section 3, see the [English lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf) and the [experiment repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab).
