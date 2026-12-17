---
title: "An AutoResearch experiment in model fine-tuning with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We set the accuracy target and asked an agent to fine-tune Qwen3.5-0.8B with LoRA to route questions between hy4-flash and hy4. See how to review the data, training plan and test results, and how the agent adjusts the plan after validation."
---

This article shows how to use PenguinHarness 0.2.22 to run an AutoResearch experiment in model fine-tuning. We described the task in plain language. The agent prepared the data, designed and ran the fine-tuning experiment, evaluated the model on a held-out test set and analyzed the results.

We wanted to fine-tune Qwen3.5-0.8B to choose an answering model based on the difficulty of each question. For simple questions, the less expensive hy4-flash answers directly with thinking disabled. For harder questions, hy4 uses its default high reasoning effort. Our goal was to use model routing to reduce inference costs while keeping accuracy close to that of using hy4 throughout.

We used DeepSeek-V4.1-Flash-1017 as the agent’s base model. Here is an example of how to describe the task.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Fine-tuning request">
Use LoRA to fine-tune Qwen3.5-0.8B to decide, from the question alone, whether hy4-flash or hy4 should answer. Minimize inference costs while keeping accuracy within two percentage points of using hy4 for every question.
Find suitable open datasets on Hugging Face, prepare the data and design the fine-tuning plan. Show me the dataset and your plan. Wait for my confirmation before starting the run.
After fine-tuning, compare the accuracy and cost of the different approaches on the test set. Analyze the results and provide a detailed experiment report.
</figure>

## 1. Building the dataset

### 1.1 Dataset selection

The agent used 1,500 questions from six [public datasets](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md#sources) on Hugging Face, drawing on SuperGPQA, WebInstruct, Big-Math, MMLU-Pro, MATH-500 and AIME 2025.

The agent selected questions with reference answers so it could grade responses automatically. The six datasets cover mathematics, natural sciences, social sciences and the humanities.

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>Figure 1. Question counts and shares by source. Select a segment or dataset name to compare the models’ first-attempt accuracy on that source.</figcaption></figure>

### 1.2 Difficulty labels

The original datasets provide questions and reference answers. The router also needs a difficulty label for each question.

The agent collected three independent answers from hy4-flash (Flash for short) and one from hy4 for each question, giving 6,000 responses in total.

The agent used the fraction of incorrect Flash answers as the label for each question. It kept both models’ answers, scores and costs to evaluate routing later.

The table shows the distribution of difficulty labels across all 1,500 questions.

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

On 200 of the remaining 1,200 questions, all four attempts were wrong. Switching to hy4 earned no extra credit on these questions. The agent excluded these 200 questions from training and validation, leaving the test set intact.

The agent split the remaining 1,000 questions 80% for training and 20% for validation.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure accuracy and answer cost after routing |

<div class="callout callout-info">
<div class="callout-title">Review the dataset</div>
<p>Check that the question mix reflects actual requests, spot-check grades and labels, and look for overlapping questions across splits. Pay particular attention to the filtering rule here. Real requests include questions both models miss. Removing those from the test set would inflate accuracy.</p>
</div>

## 2. Experiment design

### 2.1 Fine-tuning objective

We specified Qwen3.5-0.8B and LoRA. The agent defined the training objective. Given only the question text, the router should predict how often Flash would answer incorrectly.

Each training example pairs a question with its difficulty label from section 1.2. Here is the training example for the math question above.

| Field | Content |
| :--- | :--- |
| Instruction | Rate how likely a small fast model is to answer this question wrong. Reply with one number between 0 and 1. |
| Input | If a ★ b = 9a + 2b − ab + 5, what is the value of 5 ★ 1? |
| Target output | 0.67 |

### 2.2 Difficulty scores and routing

Given a new question, the router assigns probabilities to four difficulty labels (0.00, 0.33, 0.67 and 1.00). The [scoring code](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py) takes the probability-weighted average of the four labels to produce a continuous score from 0 to 1. Higher scores mean the router expects hy4-flash to make more mistakes.

The **routing threshold** is the highest difficulty score a question can have and still go to Flash. All questions share one threshold. The agent determines its value after fine-tuning and checkpoint selection.

- At or below the threshold, hy4-flash answers.
- Above the threshold, hy4 answers.

Raising the threshold sends more questions to hy4-flash. This usually reduces the bill but can lower accuracy.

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

We set the acceptable drop in accuracy. The agent designed the evaluation to measure how well the router ranks questions by difficulty and how routing affects accuracy and cost.

<div style="--md-table-prose-min:0">

| Metric | Purpose |
| :--- | :--- |
| Loss | Compare training and validation loss to check for convergence and overfitting |
| Validation AUC | Measure how well the router ranks questions by difficulty and select a checkpoint |
| Accuracy | Compare the share of correct answers with and without routing |
| Cost savings | Calculate answer costs and the percentage saved relative to hy4 alone |

</div>

The agent selects the checkpoint and threshold using only the validation set. It fixes both before measuring performance on the held-out test set.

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

After confirmation, the agent started fine-tuning on 800 training questions. Each batch held two questions, and the trainer accumulated gradients over eight batches per update. At 16 questions per update, each epoch took 50 steps, for a total of 150 steps over three epochs.

Every 25 steps, the trainer measured loss on the 200 validation questions and saved the model weights as a checkpoint. This produced six checkpoints.

In Figure 4, training loss trends downward. Validation loss rises briefly at step 75 and then resumes its decline.

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />
<figcaption>Figure 4. Training and validation loss in the workbench.</figcaption>
</figure>

### 3.2 Checkpoint selection

The agent scored the 200 validation questions with each of the [six checkpoints](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json) and compared their validation AUCs. Take a random pair of questions, one that Flash missed on its first attempt and one it answered correctly. The more often the router gives the missed question a higher difficulty score, the higher its AUC.

From step 125 to step 150, validation loss fell slightly, but AUC also fell. The agent kept **the checkpoint at step 125**, which ranked questions best. The published predictions yield a [validation AUC of 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json).

### 3.3 Routing threshold selection

With the step-125 checkpoint fixed, the agent compared accuracy and cost at different routing thresholds.

The agent had already saved both models’ responses during labeling. For each threshold, the evaluator looks up the selected model’s score and cost for each question. This **offline evaluation** requires no new calls to the answering models.

The three Flash attempts help estimate difficulty. In use, each question goes to one model for a single answer, so the evaluator counts only the selected model’s **first attempt**.

Consider this question from the validation set.

> Eight people sit around a round table. Three specific people must sit together. How many seating arrangements are possible if rotations count as the same arrangement?

The router gave it a **difficulty score of 0.1823**. Raising the threshold from 0.15 to 0.20 switches this question from hy4 to hy4-flash. Both got 720 on their first attempt, at a cost of about CNY 0.013 and CNY 0.00013 respectively.

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>Figure 5. Label probabilities and difficulty score for the seating question. Switch thresholds to see which model answers and how much it costs.</figcaption></figure>

The published run used the [evaluation script’s default rule](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/tables.py#L31). It chose the cheapest threshold that kept validation accuracy within one percentage point of hy4 alone. The two-point allowance in the example prompt applies to the final test result.

Using hy4 for every validation question gave 172 correct answers out of 200 (86.0%) for CNY 8.27. Each question is worth half a percentage point, so routing had to get **at least 170 correct**.

The agent combined the validation scores with values spaced 0.05 apart from 0 to 1. After removing duplicates, the [evaluator](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/evaluate.py) calculated the cost and number correct for each of the 219 candidate thresholds.

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 6. Switch thresholds to move the blue point. The dashed line marks 170 correct answers.</figcaption></figure>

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

WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 questions to hy4-flash saved CNY 1.55 there. On Big-Math, switching 36 saved just CNY 0.36. Savings depend on which calls the router replaces.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to Flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">Check the results against the goal</div>
<p>Routing answered 70.7% of the 300 test questions correctly. It got five fewer answers right than hy4 alone, a drop of about 1.7 percentage points, within the two-point limit in the example prompt. Answer cost fell from CNY 14.76 to CNY 12.20, a saving of 17.4%.</p>
</div>

### 3.5 Comparing fine-tuning configurations

The [14 published runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md) include nine LoRA runs, among them `s-lora16`, and five full fine-tunes. Each run used validation to select its checkpoint and threshold before evaluation on the same 300 test questions.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 9. The blue line connects the five runs on the Pareto frontier. For every gray point, at least one blue point costs less and answers more questions correctly. Hover over a point to see its cost and score. Select it to inspect the run.</figcaption></figure>

With a budget of CNY 12 for all 300 questions, `base-1` got the most answers right, scoring 216 for CNY 11.80. The cheapest run to get one more answer right was `b1-lora16` at CNY 14.16.

Changing just the number of epochs affected routing. Two runs used LoRA rank 64 and a learning rate of 5e-5 to predict whether Flash would miss at least one of three attempts. Moving from three to five epochs raised validation AUC from 0.736 to 0.741. The five-epoch router sent 35 more test questions to Flash. Savings rose from 10.2% to 20.9%, at the cost of three correct answers.

## 4. Case studies

### 4.1 How the agent adjusted the fine-tuning plan

In a [separate autonomous experiment](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2), the agent noticed signs of overfitting in the first run. Training loss fell to 0.0006 while validation loss rose to 0.487.

The baseline used LoRA rank 64, a learning rate of 5e-5 and five epochs. The router predicted whether Flash would make at least one mistake in three attempts.

The agent halved the learning rate for the second run. Validation AUC rose from 0.720 to 0.730, but the same number of correct answers now cost more.

For the third run, the agent switched to the four labels from section 1.2. A question Flash missed once now had a different training label from one it missed all three times.

| Run | Change | Val. AUC | Val. correct | Val. savings |
| :--- | :--- | ---: | ---: | ---: |
| 1 | Baseline | 0.720 | 170/200 | 24.9% |
| 2 | Learning rate of 2.5e-5 | 0.730 | 170/200 | 22.1% |
| 3 | Four difficulty labels | 0.726 | 170/200 | **28.7%** |

**The second run had the highest validation AUC, yet the agent kept the third.** AUC determined which checkpoint to keep within a run. To compare runs, the agent followed the rule in effect at the time, ranking them by validation accuracy and breaking ties by cost. All three got 170 questions right, and the third cost the least.

The agent tested only the selected model, then deployed it. On the 300 test questions, it achieved 69.3% accuracy, three percentage points below using hy4 throughout, and saved 24.4% on answer costs.

We sent the agent a single message for this experiment. **It took about 26 minutes to complete the three runs and deliver the report.**

### 4.2 Where the two models earned different scores

On the same 300 test questions, hy4 got 217 right and Flash got 182 right. The difference of 35 hides two groups. **Only hy4 earned credit on 61 questions, and only Flash earned credit on 26.**

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 10. Rows show the first attempt by Flash and columns show the first attempt by hy4. Select a cell to compare what the two models cost on those questions.</figcaption></figure>

In the upper left, both models answered 156 questions correctly. Those answers cost CNY 3.48 from hy4 and CNY 0.03 from Flash. In the lower right, neither model earned credit on 57 questions. Those attempts cost CNY 5.59 from hy4 and less than CNY 0.01 from Flash. In all, **switching to Flash would have left scores unchanged on 213 questions (71%)**.

The [response logs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) show different reasons why only Flash earned credit on the 26 questions in the upper right.

- **Truncated responses.** On 12 questions, hy4 reached the limit of 16,384 output tokens. One question asked for the probability of winning a game of tic-tac-toe after opening in the center. Flash used 49 tokens to give the accepted answer, 0. The hy4 response ended before it gave a final answer.
- **Answer format.** A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. Flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. Only Flash passed the short-answer check.

If we knew in advance which 182 questions Flash would get right, we could give it those questions and send the remaining 118 to hy4. That would add 61 correct answers for a total of **243 (81.0%)** at CNY 8.47, a saving of 42.6%. This is the [oracle comparison in the repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md). The actual router has only the question text to work with.

### 4.3 How the accuracy requirement changes routing

If accuracy matters more, we can raise the minimum number of correct validation answers and ask the agent to select a new threshold without retraining. For the `s-lora16` run in section 3, hy4 got 172 validation questions right. A one-point allowance sets the minimum at 170. A three-point allowance lowers it to 166.

Figure 11 compares five goals. Each row uses the cheapest threshold that meets the goal on validation, then applies it to the 300 test questions.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>Figure 11. Select a row to inspect its routing decisions. The upper slider changes the minimum number of correct validation answers. The lower slider lets you explore all 219 candidate thresholds.</figcaption></figure>

**Highest validation accuracy.** The best validation score was 173 correct answers. The cheapest threshold to reach it was 0.184456. It sent 80 test questions to Flash. The two models got 217 right in total, matching hy4 alone while saving 14.8%.

**Lowest cost.** At 0.515833, Flash answered every question. The leftmost point sits close to zero because all 200 validation answers cost just CNY 0.0267. On the test set, Flash got 182 of 300 right for CNY 0.0428. Flash cost CNY 1 per million output tokens and hy4 cost CNY 9. Flash averaged 82 output tokens per test question, compared with 5,387 for hy4 including reasoning.

**The rule used in this experiment.** Allowing a one-point drop on validation gave a threshold of 0.192046. It sent 88 test questions to Flash, eight more than the highest-accuracy validation policy. The bill fell from CNY 12.57 to CNY 12.20 and the number correct fell from 217 to 212.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 12. The 88 questions sent to Flash, ordered by increasing difficulty score. Each square shows how the score changed relative to using hy4 throughout.</figcaption></figure>

Of these 88 questions, 61 fell in the upper left of Figure 10 and 10 in the lower right. On the remaining 17, switching to Flash gained six correct answers and lost eleven, a net loss of five.

All five net losses came near the threshold. Select “First 81” in Figure 12 to see the gains and losses cancel out. Then select “Last 7”. Only hy4 got five of those right, and switching models made no difference on the other two.

Lowering the validation minimum further, from 170 to 166, cut the test bill from CNY 12.20 to CNY 10.91 while the test score stayed at 212. Only after testing could we see that the extra CNY 1.29 in savings cost no additional correct answers.

## 5. What we learned

The experiment showed how PenguinHarness can carry out AutoResearch for model fine-tuning. The agent can select and prepare open datasets, design and run a fine-tuning experiment, evaluate the model and analyze the results. It can also use validation results to adjust the learning rate and training objective.

Our role is to define the task, review the dataset and fine-tuning plan, and decide how much accuracy we can trade for lower costs. We then use that criterion to judge the result on the held-out test set.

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
Use validation alone to choose the model and threshold. Select the cheapest option whose validation accuracy is at most one percentage point below hy4 alone. Evaluate it once on the 300 test questions. Report each run’s validation results and explain your choice. Compare test accuracy and answer cost for hy4 alone, hy4-flash alone and the router. Check whether test accuracy fell by at most two percentage points relative to hy4 alone.
</figure>

Review the data, evaluation criteria and training settings as described in sections 1 and 2. Click **Confirm and start training**, then open the task link in the chat to follow training progress and inspect the loss curves.

### Step 3. Read the experiment report

Look at what changed in each run and whether validation results improved. In the separate learning rate experiment in Figure 14, both changes increased validation loss, so the agent kept the original rate of 1e-4.

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The workbench explains two learning rate changes. The initial rate of 1e-4 gave the lowest validation loss." />
<figcaption>Figure 14. The RSI self-evolution task records each learning rate, the best validation loss and the rationale for the next run.</figcaption>
</figure>

Compare the test accuracy with the limit in your prompt, then check the savings. Even with the same settings, a rerun may yield a different checkpoint and threshold. In Figure 15, the new router sent more questions to hy4, improving accuracy but saving less.

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The agent compares the router-lora-1 rerun with the published s-lora16 checkpoint, threshold, test accuracy and savings." />
<figcaption>Figure 15. The agent’s report compares the workbench rerun with the published results from section 3.</figcaption>
</figure>

To retrain `s-lora16` with the fixed settings from section 3, see the [English lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf) and the [experiment repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab).
