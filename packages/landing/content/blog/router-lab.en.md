---
title: "An AutoResearch experiment in model fine-tuning with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We asked a PenguinHarness agent to train a model router. It selected datasets on Hugging Face, fine-tuned Qwen3.5-0.8B with LoRA and measured how routing affected pass rates and inference costs."
---

This article describes an AutoResearch experiment in model fine-tuning with PenguinHarness 0.2.22. We described our requirements in plain language. The agent prepared the data, designed and ran the fine-tuning experiment, evaluated the model on the test set and analyzed the results.

We asked the agent to fine-tune Qwen3.5-0.8B to choose a model for each question based on its difficulty. For simple questions, the less expensive hy4-flash (Flash) answers directly with thinking disabled. For complex questions, the router selects the more capable hy4 with reasoning effort set to high. Our goal was to use model routing to reduce inference costs while keeping answers as accurate as possible.

We used DeepSeek-V4.1-Flash-1017 as the agent’s base model and gave it the following prompt.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Fine-tuning request">
Use LoRA to fine-tune Qwen3.5-0.8B as a router that decides from the question alone whether hy4-flash or hy4 should answer. Reduce inference costs as much as possible while keeping the pass rate no more than two percentage points below that of hy4 alone.
Find suitable open datasets on Hugging Face, prepare the data, design the fine-tuning plan and fine-tune the model.
After fine-tuning, compare and analyze the results on the test set and provide a detailed experiment report.
</figure>

## 1. Building the dataset

### 1.1 Dataset selection

The agent selected 1,500 questions from [six public datasets](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md#sources) on Hugging Face — SuperGPQA, WebInstruct, Big-Math, MMLU-Pro, MATH-500 and AIME 2025. The questions cover mathematics, the natural sciences, the social sciences and the humanities.

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>Figure 1. Question counts and shares by dataset. Select a slice or dataset name to compare the two models’ pass rates on that dataset.</figcaption></figure>

**Before labeling, we review the agent’s selection.** We check the share of questions from each dataset in Figure 1 and sample [questions and reference answers](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/candidates.jsonl) from each source to see whether the question types and difficulty match our needs.

### 1.2 Difficulty labels

The agent collected three independent answers from Flash and one from hy4 for each question. The [6,000 records](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) include each response, its score and its cost.

To calculate the **pass rate** for Flash, we count only its first answer to each question. Flash answered 905 questions correctly (60.3%) and hy4 answered 1,092 correctly (72.8%).

To label **difficulty**, the agent used all three answers from Flash. The fraction of incorrect answers gave each question one of four labels.

| hy4-flash errors | Difficulty | Questions |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

Consider this question from MATH-500.

> Define a ★ b = 9a + 2b − ab + 5. Find the value of 5 ★ 1.

Flash gave the correct answer, 47, on its first try, so this was one of the 905 questions it got right. It answered 37 on both later attempts. Two errors in three attempts gave the question a difficulty label of 0.67.

### 1.3 Dataset splits

The agent grouped questions by dataset, the number of correct Flash attempts and whether hy4 answered correctly. It sampled about 20% from each group for a test set of 300 questions.

Of the remaining 1,200 questions, 200 were missed by Flash on all three attempts and by hy4 on its only attempt. The agent excluded these 200 and split the other 1,000 into training (80%) and validation (20%) sets. It kept questions of this kind in the test set.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune the router |
| Validation | 200 | Select the checkpoint and routing threshold |
| Test | 300 | Measure pass rate and answer cost after routing |

<div class="callout callout-info">
<div class="callout-title">Review the dataset</div>
<p>We need to check that the mix of questions reflects our intended use, spot-check scores and difficulty labels, and verify that the three splits do not overlap. Here we also check that the test set retains questions both models missed on every attempt.</p>
</div>

## 2. Experiment design

### 2.1 Fine-tuning objective

We wanted Qwen3.5-0.8B to predict how often Flash would answer incorrectly given only the question. The agent used each question as the input and its difficulty label from section 1.2 as the target output.

| Field | Content |
| :--- | :--- |
| Instruction | Rate how likely a small fast model is to answer this question wrong. Reply with one number between 0 and 1. |
| Input | If a ★ b = 9a + 2b − ab + 5, what is the value of 5 ★ 1? |
| Target output | 0.67 |

### 2.2 Difficulty scores and routing

For a new question, the router estimates the probability of each label (0.00, 0.33, 0.67 and 1.00). The [probability-weighted average](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py) of these labels gives a difficulty score between 0 and 1. A higher score means the router expects Flash to make more mistakes.

The **routing threshold** is the highest difficulty score a question can have and still go to Flash. The agent sets it on the validation set after fine-tuning and checkpoint selection.

- At or below the threshold, hy4-flash answers.
- Above the threshold, hy4 answers.

A higher threshold sends more questions to Flash. That usually lowers costs and can reduce the pass rate.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. The router scores each question from its text. All questions share a single threshold.</figcaption></figure>

### 2.3 Fine-tuning settings

We specified Qwen3.5-0.8B and LoRA in the prompt. The agent used the LlamaFactory plugin in PenguinHarness to generate the training configuration. In the published [s-lora16](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml) run, the base model’s weights stayed frozen and only the LoRA parameters changed.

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

Consider two questions drawn at random, one that Flash missed on its first attempt and one that it got right. The more often the router assigns a higher difficulty score to the question Flash missed, the higher its AUC.

The agent chose **step 125**, which had the highest validation AUC in the [checkpoint log](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json) (0.6975). Recalculating from the published per-question predictions gives a [validation AUC of 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json). Figure 9 uses the recalculated value.

### 3.3 Routing threshold selection

With the checkpoint fixed, the agent compared pass rates and costs at different thresholds on the 200 validation questions. For each question, the evaluator looked up the score and cost of the selected model’s first attempt in the records from section 1.2. This **offline evaluation** required no new calls to either answering model.

Consider this question from the validation set.

> Eight people sit around a round table. Three specific people must sit together. How many seating arrangements are possible if rotations count as the same arrangement?

The router gave this question a score of about **0.1823**. At a threshold of 0.15, hy4 answers it. Raising the threshold to 0.20 sends it to Flash. Both gave the correct answer of 720 on their first attempt. The hy4 response cost about CNY 0.013 and the Flash response cost about CNY 0.00013.

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>Figure 5. Label probabilities and difficulty score for the seating question. Switch thresholds to see which model answers and how much it costs.</figcaption></figure>

On the 200 validation questions, hy4 alone got 172 right (86.0%) for CNY 8.27. For [threshold selection](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/tables.py#L31), this experiment allowed the validation pass rate to drop by at most one percentage point. That required **at least 170 correct answers (85.0%)**.

The agent considered each validation question’s difficulty score as a possible threshold. It also included values from 0 to 1 in steps of 0.05. After removing duplicates, the [evaluator](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/evaluate.py) calculated the number of correct answers and the cost at each of the 219 thresholds.

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 6. Switch thresholds to move the blue point. The dashed line marks 170 correct answers.</figcaption></figure>

**A threshold of 0.192046 gave the lowest cost among the options with at least 170 correct answers.** Flash answered 58 questions and hy4 answered 142. Together they got 170 right for CNY 6.43. Raising the threshold to 0.20 brought the cost down to CNY 6.08, but the models got only 166 right.

### 3.4 Test results

The agent fixed the checkpoint at step 125 and the routing threshold at 0.192046. It then compared three approaches on the same 300 test questions — Flash alone, hy4 alone and routing by difficulty.

| Policy | Correct | Pass rate | CNY | Saved |
| :--- | ---: | ---: | ---: | ---: |
| Flash | 182 | 60.7% | 0.04 | 99.7% |
| hy4 | 217 | 72.3% | 14.76 | — |
| **Router** | **212** | **70.7%** | **12.20** | **17.4%** |

The table covers only the cost of calls to the answering models. Savings are relative to using hy4 for every question. Labeling, fine-tuning and running the router are separate costs.

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 7. Pass rate and answer cost for three policies on the same 300 test questions.</figcaption></figure>

The router sent 88 questions to Flash and 212 to hy4.

| Model | Assigned | Correct | Pass rate |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| Total | 300 | 212 | 70.7% |

Flash answered 60.7% of all 300 test questions correctly. On the 88 questions the router assigned to it, its pass rate was 76.1%.

WebInstruct accounted for about 60% of the CNY 2.56 saved. Switching 26 WebInstruct questions to Flash saved CNY 1.55. Switching 36 Big-Math questions saved CNY 0.36.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to Flash, savings and the net change in correct answers relative to using hy4 throughout, by source.</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">Check the results against the goal</div>
<p>Our prompt allowed a drop of at most two percentage points. Routing gave five fewer correct answers than hy4 alone, a drop of about 1.7 percentage points on the test set. This met our requirement and reduced answer costs from CNY 14.76 to CNY 12.20, a saving of 17.4%.</p>
</div>

### 3.5 Comparing fine-tuning configurations

The [14 published runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md) include nine LoRA runs, among them `s-lora16`, and five full fine-tunes. Each run used validation to select its checkpoint and threshold before evaluation on the same 300 test questions.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 9. The blue line connects the five runs on the Pareto frontier. For every gray point, at least one blue point costs less and answers more questions correctly. Hover over a point to see its cost and score. Select it to inspect the run.</figcaption></figure>

Suppose we have CNY 12 to answer all 300 questions. Of the configurations in Figure 9 that fit the budget, `base-1` got the most questions right, with 216 correct for CNY 11.80. The least expensive configuration to get 217 right was `b1-lora16` at CNY 14.16.

Two other runs illustrate the effect of training for longer. Both used LoRA rank 64 and a learning rate of 5e-5. The objective was to predict whether Flash would make at least one mistake in three attempts.

Increasing training from three to five epochs raised validation AUC from 0.736 to 0.741. The router sent 35 more test questions to Flash. Savings rose from 10.2% to 20.9%, while the models answered three fewer questions correctly.

## 4. Case studies

### 4.1 How the agent adjusted the fine-tuning plan

In a [separate experiment](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2), we asked the agent to use each round’s validation results to decide what to change in the next round.

In the first round, the agent trained for five epochs with LoRA rank 64 and a learning rate of 5e-5. The model learned to predict whether Flash would make at least one error in three attempts. Training loss fell to 0.0006 while validation loss rose to 0.487, a sign of overfitting.

The agent halved the learning rate in round two. Validation AUC rose from 0.720 to 0.730. The number of correct answers stayed the same and savings fell from 24.9% to 22.1%.

In round three, the agent changed the objective to predicting the four difficulty labels from section 1.2. The router still got 170 validation questions right, and savings rose to 28.7%.

| Run | Change | Val. AUC | Val. correct | Val. savings |
| :--- | :--- | ---: | ---: | ---: |
| 1 | Baseline | 0.720 | 170/200 | 24.9% |
| 2 | Learning rate of 2.5e-5 | 0.730 | 170/200 | 22.1% |
| 3 | Four difficulty labels | 0.726 | 170/200 | **28.7%** |

The agent used validation AUC to select a checkpoint within each round. Across rounds, it compared validation pass rates first and used cost to break ties. All three models got 170 questions right, so **the agent chose the least expensive model, from round three**.

The agent evaluated the third model on the 300 test questions and deployed it. The test pass rate was 69.3%, three percentage points below hy4 alone. Routing reduced answer costs by 24.4%.

We sent the agent one message. About 26 minutes later, we received a report covering all three rounds.

### 4.2 Where the two models earned different scores

In section 3.4, hy4 answered 35 more test questions correctly than Flash. Comparing their first attempts question by question, we found **61 questions that only hy4 got right and 26 that only Flash got right**.

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 10. Rows show the first attempt by Flash and columns show the first attempt by hy4. Select a cell to compare what the two models cost on those questions.</figcaption></figure>

On the 156 questions both models got right, hy4 cost CNY 3.48 and Flash cost CNY 0.03. On the 57 both missed, hy4 cost CNY 5.59 and Flash cost less than CNY 0.01. Switching to Flash would leave the score unchanged on **213 questions (71%)**.

We reviewed the [responses](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl) to the 26 questions that only Flash got right. Two examples show how output length and answer format affected the score.

- **Truncated responses.** On 12 questions, hy4 reached the limit of 16,384 output tokens. One question asked for the probability of winning a game of tic-tac-toe after opening in the center. Flash used 49 tokens to give the accepted answer, 0. The hy4 response ended before it gave a final answer.
- **Answer format.** A history question asked whether the Fifteenth Amendment to the US Constitution was part of the women’s suffrage movement. The reference answer was `No`. Flash returned just `No`. The hy4 answer also began with `No`, followed by an explanation. Only Flash passed the short-answer check.

If we knew the outcomes in advance, we could send Flash the 182 questions it got right. Of the remaining 118, hy4 would get 61 right. This [oracle baseline](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md) gives **243 correct answers (81.0%)** for CNY 8.47, a saving of 42.6%. At routing time, the model sees only the question.

### 4.3 How the pass rate target affects routing

If our pass rate requirement changes, the agent can select a new threshold on the validation set without fine-tuning the router again.

For the `s-lora16` experiment in section 3, hy4 alone got 172 validation questions right. Allowing a drop of one percentage point sets the minimum at 170 correct. Allowing three points lowers it to 166. Figure 11 shows how the least expensive option for each validation target performed on the test set.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>Figure 11. Select a row to inspect its routing decisions. The upper slider changes the minimum number of correct validation answers. The lower slider lets you explore all 219 candidate thresholds.</figcaption></figure>

**Maximizing the pass rate.** Across the 219 thresholds, the highest validation pass rate was 86.5% (173/200). The lowest-cost threshold that achieved it was 0.184456. It sent 80 test questions to Flash. Together the models matched the 217 correct answers from hy4 alone and saved 14.8%.

**Minimizing cost.** At a threshold of 0.515833, the router sent every question to Flash. The leftmost point in Figure 11 sits close to zero. All 200 validation answers cost just CNY 0.0267. On the test set, Flash answered 182 of 300 questions correctly for CNY 0.0428.

Both output prices and response lengths differed. Flash cost CNY 1 per million output tokens and hy4 cost CNY 9. Flash averaged about 82 output tokens per test question, compared with 5,387 for hy4 including reasoning.

**Allowing a one-point drop in the validation pass rate.** The agent selected 0.192046 under the rule in section 3. Compared with the highest-pass-rate option, Flash handled 88 test questions instead of 80. Costs fell from CNY 12.57 to CNY 12.20 and the number of correct answers fell from 217 to 212.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 12. The 88 questions sent to Flash, ordered by increasing difficulty score. Each square shows how the score changed relative to using hy4 throughout.</figcaption></figure>

Of those 88 questions, both models got 61 right and 10 wrong. Switching to Flash gained six correct answers and lost 11, a net loss of five.

We sorted the 88 questions by increasing difficulty score. Both models got the same number right on the first 81. Of the seven closest to the threshold, five were answered correctly by hy4 alone. Switching models made no difference on the other two.

Allowing a three-point drop on the validation set raised the threshold to 0.212763. On these test questions, the two models still got 212 right and costs fell further to CNY 10.91.

## 5. What we learned

This experiment showed how PenguinHarness can carry out AutoResearch for model fine-tuning. We described the task in plain language. The agent prepared the data, designed and ran the experiment, and analyzed the results. In the multi-round experiment, it also used validation results to adjust the learning rate and training objective.

Our role was to set the pass rate and cost requirements, review the dataset, approve the plan and check the test results. In the routing experiment, the test pass rate fell by about 1.7 percentage points, within our limit. Answer costs fell by 17.4%.

## Appendix. Running an AutoResearch experiment in PenguinHarness

The experiment in section 4.1 used the [Router Lab plugin and its bundled dataset](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/c021ba236acba050068dee4cb00171d93c5f7258/plugins/router-lab/README.md#how-the-agent-runs-the-loop). Here we use the LlamaFactory plugin and the same data to have the agent adjust the fine-tuning plan based on validation results. The repository includes both models’ answers, so evaluation requires no new calls to either model.

### Step 1. Set up the agent

In the [PenguinHarness desktop app](https://penguin.ooo/download), enter your API key in the model library and select the agent’s model. We used DeepSeek V4.1 Flash.

Under **Agents**, create an agent manually and select a Linux machine with an NVIDIA GPU. For a remote GPU, add the server over SSH in the machine manager first.

Download the [LlamaFactory plugin](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) as a `.tgz` file. On the **Plugins** page, select the same machine, choose **Import plugin → File**, and install the plugin on the new agent.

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
