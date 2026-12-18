---
title: "An AutoResearch experiment in model fine-tuning with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We asked a PenguinHarness agent to train a model router. It selected datasets on Hugging Face, fine-tuned Qwen3.5-0.8B with LoRA and measured how routing affected pass rates and inference costs."
---

This article describes an AutoResearch experiment in model fine-tuning with PenguinHarness 0.2.22.

We asked the agent to fine-tune Qwen3.5-0.8B to choose a model for each question based on its difficulty. For simple questions, the less expensive hy4-flash answers directly with thinking disabled. For complex questions, the router selects the more capable hy4 with reasoning effort set to high. Our goal was to use model routing to reduce inference costs while keeping answers as accurate as possible.

We described our requirements in plain language, and the agent autonomously prepared the data, designed the fine-tuning plan, fine-tuned the model, evaluated the router and analyzed the results. On the test set, routing reduced the pass rate by about 1.7 percentage points compared with hy4 alone, while lowering answer costs from CNY 14.76 to CNY 12.20, a saving of 17.4%.

The sections below present the experiment at two levels:

- What we do: submit the fine-tuning request, review the dataset, confirm the fine-tuning plan and verify the final results (highlighted in callout boxes in each section).
- What the agent does autonomously: design the experiment, run each stage and analyze the results.

## 1. Submitting the request

We used DeepSeek-V4.1-Flash-1017 as the agent’s base model and started by sending the following prompt.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Fine-tuning request">
Use LoRA to fine-tune Qwen3.5-0.8B as a router that decides from the question alone whether hy4-flash or hy4 should answer. Reduce inference costs as much as possible while keeping the validation pass rate no more than one percentage point below that of hy4 alone.
Find suitable open datasets on Hugging Face, prepare the data, design the fine-tuning plan and fine-tune the model.
After fine-tuning, compare and analyze the results on the test set and provide a detailed experiment report.
</figure>

## 2. Dataset construction and review

Once the request is submitted, the agent builds the dataset autonomously. Below we first describe the agent’s data preparation workflow and then explain the manual review at the end of this section.

### 2.1 Dataset selection

The agent selected 1,500 questions from six public datasets on Hugging Face — SuperGPQA, WebInstruct, Big-Math, MMLU-Pro, MATH-500 and AIME 2025. The questions cover mathematics, the natural sciences, the social sciences and the humanities.

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>Figure 1. Question counts and shares by dataset. Select a slice or dataset name to compare the two models’ pass rates on that dataset.</figcaption></figure>

### 2.2 Difficulty labels

The agent collected three independent answers from hy4-flash and one from hy4 for each question. The [6,000 records](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) include each response, its score and its cost.

To calculate the pass rate for hy4-flash, we count only its first answer to each question. hy4-flash answered 905 questions correctly (60.3%) and hy4 answered 1,092 correctly (72.8%).

To label difficulty, the agent used all three answers from hy4-flash. The fraction of incorrect answers gave each question one of four labels.

| hy4-flash errors | Difficulty | Questions |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

Consider this question from MATH-500.

> Define a ★ b = 9a + 2b − ab + 5. Find the value of 5 ★ 1.

hy4-flash gave the correct answer, 47, on its first try, so this was one of the 905 questions it got right. It answered 37 on both later attempts. Two errors in three attempts gave the question a difficulty label of 0.67.

### 2.3 Dataset splits

The agent grouped questions by dataset, the number of correct hy4-flash attempts and whether hy4 answered correctly. It sampled about 20% from each group for a test set of 300 questions.

Of the remaining 1,200 questions, 200 were missed by hy4-flash on all three attempts and by hy4 on its only attempt. The agent excluded these 200 and split the other 1,000 into training (80%) and validation (20%) sets. It kept questions of this kind in the test set.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure pass rate and answer cost after routing |

<div class="callout callout-info">
<div class="callout-title">Review the dataset</div>
<p>After the agent prepares the data, we review the selected questions to confirm that the question types and difficulty match our needs, spot-check the scores and difficulty labels, and verify that no question appears in more than one of the training, validation and test sets.</p>
</div>

## 3. Fine-tuning plan design and confirmation

After the dataset is approved, the agent designs the fine-tuning plan autonomously. Below we first describe the agent’s plan design and then explain the manual confirmation at the end of this section.

### 3.1 Fine-tuning objective

We wanted Qwen3.5-0.8B to predict how often hy4-flash would answer incorrectly given only the question. The agent formatted the 800 training questions as training examples, using each question as the input and its difficulty label from section 2.2 as the target output.

| Field | Content |
| :--- | :--- |
| Instruction | Rate how likely a small fast model is to answer this question wrong. Reply with one number between 0 and 1. |
| Input | If a ★ b = 9a + 2b − ab + 5, what is the value of 5 ★ 1? |
| Target output | 0.67 |

### 3.2 Difficulty scores and routing

For a new question, the router estimates the probability of each label (0.00, 0.33, 0.67 and 1.00). The probability-weighted average of these labels gives a difficulty score between 0 and 1. A higher score means the router expects hy4-flash to make more mistakes.

The routing threshold is the highest difficulty score a question can have and still go to hy4-flash. The agent sets it on the validation set after fine-tuning and checkpoint selection.

- At or below the threshold, hy4-flash answers.
- Above the threshold, hy4 answers.

A higher threshold sends more questions to hy4-flash. That usually lowers costs and can reduce the pass rate.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. The router scores each question from its text. All questions share a single threshold.</figcaption></figure>

### 3.3 Fine-tuning settings

We specified Qwen3.5-0.8B and LoRA in the prompt. During fine-tuning, the base model’s weights stayed fixed and only the LoRA parameters changed.

The agent used the LlamaFactory plugin in PenguinHarness to generate the training configuration. The table shows the main parameters of `s-lora16`, the configuration used in this experiment.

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

### 3.4 Evaluation plan

<div style="--md-table-prose-min:0">

| Metric | Purpose |
| :--- | :--- |
| Loss | Compare training and validation loss to check for convergence and overfitting |
| Validation AUC | Measure how well the router ranks questions by difficulty and select a checkpoint |
| Pass rate | Compare the fraction of questions answered correctly by hy4 alone, hy4-flash alone and routing |
| Cost savings | Calculate answer costs and the percentage saved relative to hy4 alone |

</div>

Our prompt required the test pass rate to drop by at most two percentage points. On the validation set, the agent selects the model checkpoint by validation AUC, and selects the routing threshold by limiting the validation pass rate drop to at most one percentage point and choosing the lowest-cost option. With the checkpoint and threshold fixed, the agent evaluates the final pass rate and answer cost on the test set.

<div class="callout callout-info">
<div class="callout-title">Confirm the fine-tuning plan</div>
<p>Before starting the run, we review the training examples and evaluation plan, then check the learning rate, number of epochs and LoRA settings. Once the GPU and estimated runtime fit our budget, we click “Confirm and start training” in the workbench.</p>
</div>

<figure class="post-figure" data-figure="training-config">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-en.webp" width="860" height="1000" style="aspect-ratio:860/1000;width:min(100%,540px)" loading="lazy" alt="The agent’s run checklist with the model, dataset, LoRA settings, GPU and estimated time" />
<figcaption>Figure 3. The agent’s run checklist. Figures 3 and 4 show router-lora-1, a workbench rerun. Section 4 reports the evaluation results of the published s-lora16 run.</figcaption>
</figure>

## 4. Fine-tuning and result verification

### 4.1 Fine-tuning

Once we approved the plan, the agent fine-tuned Qwen3.5-0.8B with LoRA on 800 training questions. Each parameter update used eight batches of two questions, or 16 questions per step. Training took 50 steps per epoch and 150 steps over three epochs.

Every 25 steps, the training program measured loss on the 200 validation questions and saved the current model parameters as a checkpoint. The run produced six checkpoints.

In Figure 4, training loss trends downward. Validation loss rises briefly at step 75 and then resumes its decline.

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />
<figcaption>Figure 4. Training and validation loss in the workbench.</figcaption>
</figure>

### 4.2 Checkpoint selection

After fine-tuning, the agent scored all 200 validation questions with each of the six checkpoints. It compared their validation AUC to see how well each one ranked questions by difficulty.

Consider two questions drawn at random, one that hy4-flash missed on its first attempt and one that it got right. The more often the router assigns a higher difficulty score to the question hy4-flash missed, the higher its AUC.

The agent chose step 125, which had the highest validation AUC in the [checkpoint log](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json) (0.6975). Recalculating from the published per-question predictions gives a [validation AUC of 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json).

### 4.3 Routing threshold selection

With the checkpoint fixed, the agent compared pass rates and costs at different thresholds on the 200 validation questions. For each question, the evaluator looked up the score and cost of the selected model’s first attempt in the records from section 2.2. This offline evaluation required no new calls to either answering model.

Consider this question from the validation set.

> Eight people sit around a round table. Three specific people must sit together. How many seating arrangements are possible if rotations count as the same arrangement?

The router gave this question a score of about 0.1823. At a threshold of 0.15, hy4 answers it. Raising the threshold to 0.20 sends it to hy4-flash. Both gave the correct answer of 720 on their first attempt. The hy4 response cost about CNY 0.013 and the hy4-flash response cost about CNY 0.00013.

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>Figure 5. Label probabilities and difficulty score for the seating question. Switch thresholds to see which model answers and how much it costs.</figcaption></figure>

On the 200 validation questions, hy4 alone got 172 right (86.0%) for CNY 8.27. For threshold selection, this experiment allowed the validation pass rate to drop by at most one percentage point. That required at least 170 correct answers (85.0%).

The agent generated 219 candidate thresholds from the validation difficulty scores, and the evaluator calculated the number of correct answers and the cost at each threshold.

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 6. Each point represents a candidate threshold. Higher points have more correct answers, and points farther left cost less. The dashed line marks 170 correct answers.</figcaption></figure>

Six thresholds tied for the highest validation pass rate in Figure 6, at 86.5% (173/200). Of the six, 0.184456 had the lowest cost at CNY 6.57.

The seating question in Figure 5 scored 0.182309. Raising the threshold from 0.182261 to 0.184456 moved that question and three others from hy4 to hy4-flash. Both models got all four right, so the pass rate stayed the same while the total cost fell from CNY 6.69 to CNY 6.57.

The experiment required at least 170 correct answers. The agent chose the leftmost point on or above the dashed line, at 0.192046. hy4-flash answered 58 questions and hy4 answered 142. Together they got 170 right for CNY 6.43. Raising the threshold to 0.20 brought the cost down to CNY 6.08, but the models got only 166 right.

### 4.4 Test results

The agent fixed the checkpoint at step 125 and the routing threshold at 0.192046. It then compared three approaches on the same 300 test questions — hy4-flash alone, hy4 alone and routing by difficulty.

| Policy | Correct | Pass rate | CNY | Saved |
| :--- | ---: | ---: | ---: | ---: |
| hy4-flash | 182 | 60.7% | 0.04 | 99.7% |
| hy4 | 217 | 72.3% | 14.76 | — |
| **Router** | **212** | **70.7%** | **12.20** | **17.4%** |

The table covers only the cost of calls to the answering models. Savings are relative to using hy4 for every question. Labeling, fine-tuning and running the router are separate costs.

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 7. Pass rate and answer cost for three policies on the same 300 test questions.</figcaption></figure>

The router sent 88 questions to hy4-flash and 212 to hy4.

| Model | Assigned | Correct | Pass rate |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| Total | 300 | 212 | 70.7% |

The router assigned questions with lower difficulty scores to hy4-flash. hy4-flash answered 60.7% of all 300 test questions correctly, and 76.1% of the 88 questions assigned to it.

WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 WebInstruct questions to hy4-flash saved CNY 1.55. Switching 36 Big-Math questions saved CNY 0.36.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to hy4-flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">Check the results against the goal</div>
<p>Our prompt allowed a drop of at most two percentage points. Routing gave five fewer correct answers than hy4 alone, a drop of about 1.7 percentage points on the test set. This met our requirement and reduced answer costs from CNY 14.76 to CNY 12.20, a saving of 17.4%.</p>
</div>

## 5. Case studies

### 5.1 Where the two models differed

On the 300 test questions, hy4-flash got 182 right and hy4 got 217 right. Figure 9 groups the questions by how each model answered.

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 9. The 300 test questions fall into four groups based on which models answered correctly. Select a group to compare costs.</figcaption></figure>

Both models got 156 questions right and 57 wrong. On these 213 questions (71%), the choice of model made no difference to the score. For the 57 questions both missed, hy4 cost CNY 5.59 and hy4-flash cost less than CNY 0.01.

Of the remaining 87 questions, only hy4 got 61 right and only hy4-flash got 26 right. We reviewed the responses to those 26 questions. Two examples show how output length and answer format affected the score.

- Truncated responses. On 12 questions, hy4 reached the limit of 16,384 output tokens. One question asked for the probability of winning a game of tic-tac-toe after opening in the center. hy4-flash used 49 tokens to give the accepted answer, 0. The hy4 response ended before it gave a final answer.
- Answer format. A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. hy4-flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. Only hy4-flash passed the short-answer check.

Starting from the 182 questions hy4-flash got right, suppose we could identify in advance the 61 questions only hy4 got right. Sending those 61 to hy4 and the other 239 to hy4-flash would give us 243 correct answers for CNY 2.88. Both models missed the remaining 57 questions, so the highest possible pass rate with these recorded answers is 81.0%.

### 5.2 How the pass rate target affects routing

When we change the pass rate target, the agent can select a new threshold on the validation set without fine-tuning the router again. Figure 10 compares five policies on the same test questions.

<figure class="post-figure" data-figure="threshold-comparison" data-widget="router-lab-threshold"><figcaption>Figure 10. Select a row to see how many questions each model answered. Costs and savings in the table refer to the test set.</figcaption></figure>

**Highest validation pass rate.** Six thresholds achieved the highest pass rate on the validation set, 86.5% (173/200). Of those six, 0.184456 had the lowest cost.

At this threshold, the router sent 80 test questions to hy4-flash. Six answers changed from wrong to right and six from right to wrong. The router matched the 217 correct answers (72.3%) from hy4 alone and cut costs from CNY 14.76 to CNY 12.57, a saving of 14.8%.

**Allowing a one-point drop in the validation pass rate.** This was the target in section 4. Raising the threshold to 0.192046 sent 88 test questions to hy4-flash, up from 80. Costs fell to CNY 12.20 and correct answers fell from 217 to 212.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 11. The 88 questions sent to hy4-flash, ordered by increasing difficulty score. Each square shows how the score changed relative to using hy4 throughout.</figcaption></figure>

On those 88 questions, switching to hy4-flash gained six correct answers and lost 11, a net loss of five.

We sorted the 88 questions by increasing difficulty score. Both models got the same number right on the first 81. Of the seven closest to the threshold, only hy4 got five right. Switching to hy4-flash made no difference on the other two.

Allowing a three-point drop on the validation set raised the threshold to 0.212763. The router still got 212 test questions right and costs fell further to CNY 10.91. On the validation set, however, 0.212763 got only 166 questions right (83.0%), below the requirement of at least 170 (85.0%). Because the threshold must be chosen on the validation set before testing rather than selected from test results, the experiment used 0.192046.

**Lowest cost.** At 0.515833, hy4-flash answered all 300 test questions for CNY 0.0428. The pass rate fell to 60.7% (182/300).

Both output prices and response lengths differed. hy4-flash cost CNY 1 per million output tokens and hy4 cost CNY 9. hy4-flash averaged about 82 output tokens per test question, compared with 5,387 for hy4 including reasoning.

**How little could we spend for the same 217 correct answers?**

At a threshold of 0.184456, the answers cost CNY 12.57. We used the recorded scores and costs for each question to calculate the minimum cost under two different constraints.

To keep the score on every question identical to that of hy4, we could send hy4-flash the 213 questions both models got right or both got wrong. Leaving the other 87 with hy4 would bring the cost down to CNY 5.71.

If we only need the same total, we can spend less. Using hy4-flash alone gives 182 correct answers, 35 short of 217.

Among the 61 questions that only hy4 got right, we could choose the 35 with the smallest increase in cost when switching to hy4. Sending the other 265 to hy4-flash brings the minimum cost for 217 correct answers to CNY 0.73.

<figure class="post-figure" data-figure="equal-pass-cost" data-widget="router-lab-equal-pass-cost"><figcaption>Figure 12. All four policies yield 217 correct answers. The first two rows show test results. The other two use the recorded scores and costs for each question to calculate theoretical costs. Savings are relative to hy4 alone.</figcaption></figure>

We trained the router to estimate how often hy4-flash would make a mistake. A follow-up experiment could train it to predict when switching to hy4 would turn a wrong answer into a correct one and how much extra that switch would cost. We could then compare the two routers at the same pass rate.

## 6. What we learned

This experiment demonstrated how PenguinHarness handles AutoResearch for model fine-tuning. We described the task in plain language, set the pass rate and cost requirements, reviewed the dataset and approved the plan. The agent prepared the data, designed and ran the fine-tuning experiment, tested the router and analyzed the results.

On the 300 test questions, the pass rate fell by about 1.7 percentage points compared with hy4 alone, within our two-point limit. Answer costs fell from CNY 14.76 to CNY 12.20, a saving of 17.4%.

The [Router Lab repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab) contains the datasets, fine-tuning configurations, evaluation code and per-question responses used in this experiment.

## Appendix. Running an AutoResearch experiment in PenguinHarness

Below we show how to run an AutoResearch model fine-tuning experiment with PenguinHarness and the LlamaFactory plugin.

### Step 1. Set up the agent

In the [PenguinHarness desktop app](https://penguin.ooo/download), enter your API key in the model library and select the agent’s model. We used DeepSeek V4.1 Flash.

Under Agents, create an agent manually and select a Linux machine with an NVIDIA GPU. For a remote GPU, add the server over SSH in the machine manager first.

Download the [LlamaFactory plugin](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) as a `.tgz` file. On the Plugins page, select the same machine, choose Import plugin → File, and install the plugin on the new agent.

<figure class="post-figure" data-figure="agent-plugin">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-en.webp" width="896" height="716" style="aspect-ratio:896/716;width:min(100%,448px)" loading="lazy" alt="LlamaFactory installed on the LlamaFactory Lab agent on my-gpu-server" />
<figcaption>Figure 13. Check the server and agent names on the installation screen.</figcaption>
</figure>

### Step 2. Send the fine-tuning request

Start a new chat with the agent, select an empty folder as the workspace and send the following prompt.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Run the experiment on the published dataset">
Use LoRA to fine-tune Qwen3.5-0.8B as a router that decides from the question alone whether hy4-flash or hy4 should answer. Reduce inference costs as much as possible while keeping the validation pass rate no more than one percentage point below that of hy4 alone.
Find suitable open datasets on Hugging Face, prepare the data, design the fine-tuning plan and fine-tune the model.
After fine-tuning, compare and analyze the results on the test set and provide a detailed experiment report.
</figure>

Use the checks in sections 2 and 3 to review the dataset and approve the plan. Click “Confirm and start training” and open the task link to see progress and loss curves.

### Step 3. Read the experiment report

Start by comparing each change with its validation results. In Figure 14, both learning rates the agent tried produced higher validation loss than the original 1e-4, so the agent kept 1e-4.

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The workbench explains two learning rate changes. The initial rate of 1e-4 gave the lowest validation loss." />
<figcaption>Figure 14. The RSI self-evolution task records each learning rate, the best validation loss and the rationale for the next run.</figcaption>
</figure>

Finally, compare the test pass rate and savings with the requirements in the prompt. Figure 15 compares the rerun with the results in section 4. The retrained router sent more questions to hy4, raising the test pass rate and reducing savings.

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The agent compares the router-lora-1 rerun with the published s-lora16 checkpoint, threshold, test pass rate and savings." />
<figcaption>Figure 15. The agent’s report compares the workbench rerun with the published results from section 4.</figcaption>
</figure>

To retrain `s-lora16` with the fixed settings from section 4, see the [English lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf).
