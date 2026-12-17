---
title: "An AutoResearch experiment in model fine-tuning with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We asked a PenguinHarness agent to train a model router. It selected datasets on Hugging Face, fine-tuned Qwen3.5-0.8B with LoRA and measured how routing affected pass rates and inference costs."
---

This article describes an AutoResearch experiment in model fine-tuning with PenguinHarness 0.2.22. We described our requirements in plain language. The agent prepared the data, designed and ran the fine-tuning experiment, evaluated the model on the test set and analyzed the results.

We asked the agent to fine-tune Qwen3.5-0.8B to choose a model for each question based on its difficulty. For simple questions, the less expensive hy4-flash answers directly with thinking disabled. For complex questions, the router selects the more capable hy4 with reasoning effort set to high. Our goal was to use model routing to reduce inference costs while keeping answers as accurate as possible.

We used DeepSeek-V4.1-Flash-1017 as the agent’s base model and gave it the following prompt.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Fine-tuning request">
Use LoRA to fine-tune Qwen3.5-0.8B as a router that decides from the question alone whether hy4-flash or hy4 should answer. Reduce inference costs as much as possible while keeping the pass rate no more than two percentage points below that of hy4 alone.
Find suitable open datasets on Hugging Face, prepare the data, design the fine-tuning plan and fine-tune the model.
After fine-tuning, compare and analyze the results on the test set and provide a detailed experiment report.
</figure>

## 1. Building the dataset

### 1.1 Dataset selection

The agent selected 1,500 questions from six public datasets on Hugging Face — SuperGPQA, WebInstruct, Big-Math, MMLU-Pro, MATH-500 and AIME 2025. The questions cover mathematics, the natural sciences, the social sciences and the humanities.

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>Figure 1. Question counts and shares by dataset. Select a slice or dataset name to compare the two models’ pass rates on that dataset.</figcaption></figure>

Before the agent processes the data further, we review the questions it selected to check that the question types and difficulty match our needs.

### 1.2 Difficulty labels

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

### 1.3 Dataset splits

The agent grouped questions by dataset, the number of correct hy4-flash attempts and whether hy4 answered correctly. It sampled about 20% from each group for a test set of 300 questions.

Of the remaining 1,200 questions, 200 were missed by hy4-flash on all three attempts and by hy4 on its only attempt. The agent excluded these 200 and split the other 1,000 into training (80%) and validation (20%) sets. It kept questions of this kind in the test set.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure pass rate and answer cost after routing |

<div class="callout callout-info">
<div class="callout-title">Review the dataset</div>
<p>After the agent prepares the data, we spot-check the scores and difficulty labels and verify that no question appears in more than one of the training, validation and test sets.</p>
</div>

## 2. Experiment design

### 2.1 Fine-tuning objective

We wanted Qwen3.5-0.8B to predict how often hy4-flash would answer incorrectly given only the question. The agent used each question as the input and its difficulty label from section 1.2 as the target output.

| Field | Content |
| :--- | :--- |
| Instruction | Rate how likely a small fast model is to answer this question wrong. Reply with one number between 0 and 1. |
| Input | If a ★ b = 9a + 2b − ab + 5, what is the value of 5 ★ 1? |
| Target output | 0.67 |

### 2.2 Difficulty scores and routing

For a new question, the router estimates the probability of each label (0.00, 0.33, 0.67 and 1.00). The probability-weighted average of these labels gives a difficulty score between 0 and 1. A higher score means the router expects hy4-flash to make more mistakes.

The routing threshold is the highest difficulty score a question can have and still go to hy4-flash. The agent sets it on the validation set after fine-tuning and checkpoint selection.

- At or below the threshold, hy4-flash answers.
- Above the threshold, hy4 answers.

A higher threshold sends more questions to hy4-flash. That usually lowers costs and can reduce the pass rate.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. The router scores each question from its text. All questions share a single threshold.</figcaption></figure>

### 2.3 Fine-tuning settings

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

### 2.4 Evaluation plan

<div style="--md-table-prose-min:0">

| Metric | Purpose |
| :--- | :--- |
| Loss | Compare training and validation loss to check for convergence and overfitting |
| Validation AUC | Measure how well the router ranks questions by difficulty and select a checkpoint |
| Pass rate | Compare the fraction of questions answered correctly by hy4 alone, hy4-flash alone and routing |
| Cost savings | Calculate answer costs and the percentage saved relative to hy4 alone |

</div>

The agent selects the checkpoint and threshold on the validation set. We then use the test pass rate and cost to check whether the router meets the requirements in our prompt.

<div class="callout callout-info">
<div class="callout-title">Confirm the fine-tuning plan</div>
<p>Before starting the run, we review the training examples and evaluation plan, then check the learning rate, number of epochs and LoRA settings. Once the GPU and estimated runtime fit our budget, we click “Confirm and start training” in the workbench.</p>
</div>

<figure class="post-figure" data-figure="training-config">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-en.webp" width="860" height="1000" style="aspect-ratio:860/1000;width:min(100%,540px)" loading="lazy" alt="The agent’s run checklist with the model, dataset, LoRA settings, GPU and estimated time" />
<figcaption>Figure 3. The agent’s run checklist. Figures 3 and 4 show router-lora-1, a workbench rerun. Section 3 reports the evaluation results of the published s-lora16 run.</figcaption>
</figure>

## 3. Fine-tuning and results

### 3.1 Fine-tuning

Once we approved the plan, the agent fine-tuned Qwen3.5-0.8B with LoRA on 800 training questions. Each parameter update used eight batches of two questions, or 16 questions per step. Training took 50 steps per epoch and 150 steps over three epochs.

Every 25 steps, the training program measured loss on the 200 validation questions and saved the current model parameters as a checkpoint. The run produced six checkpoints.

In Figure 4, training loss trends downward. Validation loss rises briefly at step 75 and then resumes its decline.

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />
<figcaption>Figure 4. Training and validation loss in the workbench.</figcaption>
</figure>

### 3.2 Checkpoint selection

After fine-tuning, the agent scored all 200 validation questions with each of the six checkpoints. It compared their validation AUC to see how well each one ranked questions by difficulty.

Consider two questions drawn at random, one that hy4-flash missed on its first attempt and one that it got right. The more often the router assigns a higher difficulty score to the question hy4-flash missed, the higher its AUC.

The agent chose step 125, which had the highest validation AUC in the [checkpoint log](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json) (0.6975). Recalculating from the published per-question predictions gives a [validation AUC of 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json). Figure 9 uses the recalculated value.

### 3.3 Routing threshold selection

With the checkpoint fixed, the agent compared pass rates and costs at different thresholds on the 200 validation questions. For each question, the evaluator looked up the score and cost of the selected model’s first attempt in the records from section 1.2. This offline evaluation required no new calls to either answering model.

Consider this question from the validation set.

> Eight people sit around a round table. Three specific people must sit together. How many seating arrangements are possible if rotations count as the same arrangement?

The router gave this question a score of about 0.1823. At a threshold of 0.15, hy4 answers it. Raising the threshold to 0.20 sends it to hy4-flash. Both gave the correct answer of 720 on their first attempt. The hy4 response cost about CNY 0.013 and the hy4-flash response cost about CNY 0.00013.

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>Figure 5. Label probabilities and difficulty score for the seating question. Switch thresholds to see which model answers and how much it costs.</figcaption></figure>

On the 200 validation questions, hy4 alone got 172 right (86.0%) for CNY 8.27. For threshold selection, this experiment allowed the validation pass rate to drop by at most one percentage point. That required at least 170 correct answers (85.0%).

The agent considered each validation question’s difficulty score as a possible threshold. It also included values from 0 to 1 in steps of 0.05. After removing duplicates, the evaluator calculated the number of correct answers and the cost at each of the 219 thresholds.

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 6. Each point represents a candidate threshold. Higher points have more correct answers, and points farther left cost less. The dashed line marks 170 correct answers.</figcaption></figure>

Six thresholds tied for the highest validation pass rate in Figure 6, at 86.5% (173/200). Of the six, 0.184456 had the lowest cost at CNY 6.57.

The seating question in Figure 5 scored 0.182309. Raising the threshold from 0.182261 to 0.184456 moved that question and three others from hy4 to hy4-flash. Both models got all four right, so the pass rate stayed the same while the total cost fell from CNY 6.69 to CNY 6.57.

The experiment required at least 170 correct answers. The agent chose the leftmost point on or above the dashed line, at 0.192046. hy4-flash answered 58 questions and hy4 answered 142. Together they got 170 right for CNY 6.43. Raising the threshold to 0.20 brought the cost down to CNY 6.08, but the models got only 166 right.

### 3.4 Test results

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

hy4-flash answered 60.7% of all 300 test questions correctly. On the 88 questions the router assigned to it, its pass rate was 76.1%.

WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 WebInstruct questions to hy4-flash saved CNY 1.55. Switching 36 Big-Math questions saved CNY 0.36.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to hy4-flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">Check the results against the goal</div>
<p>Our prompt allowed a drop of at most two percentage points. Routing gave five fewer correct answers than hy4 alone, a drop of about 1.7 percentage points on the test set. This met our requirement and reduced answer costs from CNY 14.76 to CNY 12.20, a saving of 17.4%.</p>
</div>

### 3.5 Comparing fine-tuning configurations

The [14 published runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md) include nine LoRA runs, among them `s-lora16`, and five full fine-tunes. Each run used validation to select its checkpoint and threshold before evaluation on the same 300 test questions.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 9. The blue line connects the five runs on the Pareto frontier. For every gray point, at least one blue point costs less and answers more questions correctly. Hover over a point to see its cost and score. Select it to inspect the run.</figcaption></figure>

Suppose we have CNY 12 to answer all 300 questions. Of the configurations in Figure 9 that fit the budget, `base-1` got the most questions right, with 216 correct for CNY 11.80. The least expensive configuration to get 217 right was `b1-lora16` at CNY 14.16.

Two other runs illustrate the effect of training for longer. Both used LoRA rank 64 and a learning rate of 5e-5. The objective was to predict whether hy4-flash would make at least one mistake in three attempts.

Increasing training from three to five epochs raised validation AUC from 0.736 to 0.741. The router sent 35 more test questions to hy4-flash. Savings rose from 10.2% to 20.9%, while the models answered three fewer questions correctly.

## 4. Case studies

### 4.1 Where the two models earned different scores

In section 3.4, hy4 answered 35 more test questions correctly than hy4-flash. Comparing their first attempts question by question, we found 61 questions that only hy4 got right and 26 that only hy4-flash got right.

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 10. The 300 test questions fall into four groups based on which models answered correctly. Select a group to compare costs.</figcaption></figure>

On the 156 questions both models got right, hy4 cost CNY 3.48 and hy4-flash cost CNY 0.03. On the 57 both missed, hy4 cost CNY 5.59 and hy4-flash cost less than CNY 0.01. Switching to hy4-flash would leave the score unchanged on 213 questions (71%).

We reviewed the responses to the 26 questions that only hy4-flash got right. Two examples show how output length and answer format affected the score.

- Truncated responses. On 12 questions, hy4 reached the limit of 16,384 output tokens. One question asked for the probability of winning a game of tic-tac-toe after opening in the center. hy4-flash used 49 tokens to give the accepted answer, 0. The hy4 response ended before it gave a final answer.
- Answer format. A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. hy4-flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. Only hy4-flash passed the short-answer check.

If we knew the outcomes in advance, we could send hy4-flash the 182 questions it got right. Of the remaining 118, hy4 would get 61 right. This oracle baseline gives 243 correct answers (81.0%) for CNY 8.47, a saving of 42.6%. At routing time, the model sees only the question.

### 4.2 How the pass rate target affects routing

If we change the pass rate requirement, the agent can select a new threshold on the validation set without fine-tuning the router again.

Figure 11 compares five goals for the same router. For each goal, the agent selected the lowest-cost threshold that met the requirement on the validation set, then evaluated it on the 300 test questions.

<figure class="post-figure" data-figure="threshold-comparison" data-widget="router-lab-threshold"><figcaption>Figure 11. Select a row to see how many questions each model answered. Costs and savings in the table refer to the test set.</figcaption></figure>

**Maximizing the pass rate.** At 0.184456, the router sent 52 validation questions to hy4-flash. Switching models gained four correct answers and lost three, bringing the total to 173, one more than hy4 alone.

The same threshold sent 80 test questions to hy4-flash. Six answers changed from wrong to right and six from right to wrong. The total matched the 217 correct answers from hy4 alone, at a saving of 14.8%.

**Minimizing cost.** At 0.515833, hy4-flash answered every question. The 200 validation questions cost CNY 0.0267 and the 300 test questions cost CNY 0.0428. The test pass rate fell to 60.7% (182/300).

Both output prices and response lengths differed. hy4-flash cost CNY 1 per million output tokens and hy4 cost CNY 9. hy4-flash averaged about 82 output tokens per test question, compared with 5,387 for hy4 including reasoning.

**Allowing a one-point drop in the validation pass rate.** The agent selected 0.192046 under the rule in section 3. Compared with the highest-pass-rate option, hy4-flash handled 88 test questions instead of 80. Costs fell from CNY 12.57 to CNY 12.20 and the number of correct answers fell from 217 to 212.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 12. The 88 questions sent to hy4-flash, ordered by increasing difficulty score. Each square shows how the score changed relative to using hy4 throughout.</figcaption></figure>

Of those 88 questions, both models got 61 right and 10 wrong. Switching to hy4-flash gained six correct answers and lost 11, a net loss of five.

We sorted the 88 questions by increasing difficulty score. Both models got the same number right on the first 81. Of the seven closest to the threshold, five were answered correctly by hy4 alone. Switching models made no difference on the other two.

Allowing a three-point drop on the validation set raised the threshold to 0.212763. On these test questions, the two models still got 212 right and costs fell further to CNY 10.91.

## 5. What we learned

This experiment showed how PenguinHarness can carry out AutoResearch for model fine-tuning. We described the task in plain language. The agent prepared the data, designed and ran the experiment, and analyzed the results.

Our role was to set the pass rate and cost requirements, review the dataset, approve the plan and check the test results. In the routing experiment, the test pass rate fell by about 1.7 percentage points, within our limit. Answer costs fell by 17.4%.

## Appendix. Running an AutoResearch experiment in PenguinHarness

This exercise uses the LlamaFactory plugin to let the agent adjust the fine-tuning plan based on validation results. The repository includes both models’ answers, so evaluation requires no new calls to either model.

### Step 1. Set up the agent

In the [PenguinHarness desktop app](https://penguin.ooo/download), enter your API key in the model library and select the agent’s model. We used DeepSeek V4.1 Flash.

Under Agents, create an agent manually and select a Linux machine with an NVIDIA GPU. For a remote GPU, add the server over SSH in the machine manager first.

Download the [LlamaFactory plugin](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) as a `.tgz` file. On the Plugins page, select the same machine, choose Import plugin → File, and install the plugin on the new agent.

<figure class="post-figure" data-figure="agent-plugin">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-en.webp" width="896" height="716" style="aspect-ratio:896/716;width:min(100%,448px)" loading="lazy" alt="LlamaFactory installed on the LlamaFactory Lab agent on my-gpu-server" />
<figcaption>Figure 13. Check the server and agent names on the installation screen.</figcaption>
</figure>

### Step 2. Send the fine-tuning request

For this run, we specify the dataset, initial configuration and evaluation code from the experiment repository. Start a new chat with the agent, select an empty folder as the workspace and send the following prompt.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Run the experiment on the published dataset">
Fine-tune Qwen3.5-0.8B with LoRA to route questions between hy4-flash with thinking disabled and hy4 with its default reasoning mode based on the question alone. Use the data splits, recorded answers and evaluator at https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab
Show me the data splits, sample labels and s-lora16 settings. Wait for my confirmation before starting the first run. Use the loss curves and validation results to decide whether to run one or two more experiments. Change one thing per run and record the reason and outcome.
Use only validation results to choose the model and threshold. Select the least expensive option whose validation pass rate is no more than one percentage point below that of hy4 alone.
Evaluate the selected option once on the 300 test questions. Report each round’s validation results and explain your choice. Compare test pass rates and costs for hy4 alone, hy4-flash alone and routing by difficulty. Check whether the pass rate fell by at most two percentage points relative to hy4 alone.
</figure>

Use the checks in sections 1 and 2 to review the dataset and approve the plan. Click “Confirm and start training” and open the task link to see progress and loss curves.

### Step 3. Read the experiment report

Start by comparing each change with its validation results. In Figure 14, both learning rates the agent tried produced higher validation loss than the original 1e-4, so the agent kept 1e-4.

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The workbench explains two learning rate changes. The initial rate of 1e-4 gave the lowest validation loss." />
<figcaption>Figure 14. The RSI self-evolution task records each learning rate, the best validation loss and the rationale for the next run.</figcaption>
</figure>

Finally, compare the test pass rate and savings with the requirements in the prompt. Figure 15 compares the rerun with the results in section 3. The retrained router sent more questions to hy4, raising the test pass rate and reducing savings.

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The agent compares the router-lora-1 rerun with the published s-lora16 checkpoint, threshold, test pass rate and savings." />
<figcaption>Figure 15. The agent’s report compares the workbench rerun with the published results from section 3.</figcaption>
</figure>

To retrain `s-lora16` with the fixed settings from section 3, see the [English lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf) and the [experiment repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab).
