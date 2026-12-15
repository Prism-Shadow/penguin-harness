---
title: "Training a 0.8B router to choose between language models with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "Fine-tune Qwen3.5-0.8B on 800 questions in the PenguinHarness desktop app. Learn how to label difficulty, choose a routing threshold and compare costs and accuracy on 300 test questions."
---

This article shows how to use the [LlamaFactory plugin](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.5.0) in PenguinHarness 0.2.22 to fine-tune Qwen3.5-0.8B as a router. A lightweight model can often handle a straightforward question, while a harder problem may benefit from more reasoning. We used LoRA to train the router to choose between hy4-flash (No-Think) and hy4 (High) based on the question alone. We wanted to know how much we could reduce the cost of answering questions while keeping accuracy close to that of hy4. We cover the data, the routing rule and the steps to reproduce the experiment in the desktop app, then examine the results question by question.

## 1. Building and labeling the dataset

### 1.1 Question sources

[Router Lab](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab) draws 1,500 questions from six public datasets. Each has a reference answer that we can check automatically against a choice, a number or a short answer[^1].

| Source | Questions | Share |
| :--- | ---: | ---: |
| SuperGPQA | 450 | 30% |
| WebInstruct | 345 | 23% |
| Big-Math | 300 | 20% |
| MMLU-Pro | 225 | 15% |
| MATH-500 | 150 | 10% |
| AIME 2025 | 30 | 2% |

### 1.2 Labeling difficulty from mistakes

For each question, hy4-flash made three independent attempts with thinking off. We also recorded one answer from hy4 with its default thinking setting, giving us 6,000 attempts in total[^2]. The router predicts how likely hy4-flash is to miss a question, so **the difficulty label is the fraction of its three attempts that were wrong**.

| Mistakes | Label | Questions |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

One MATH-500 training question defines a ★ b = 9a + 2b − ab + 5 and asks for 5 ★ 1. The three answers from hy4-flash were 47, 37 and 37. Only the first was correct, so the label is 2 ÷ 3 ≈ 0.67[^3].

### 1.3 Training, validation and test splits

We first set aside 300 test questions, stratified by source and the two models’ results. Of the remaining 1,200, there were 200 where all four attempts failed. Switching models would not have earned a point on those questions. We excluded them and split the remaining 1,000 questions 80/20 for training and validation.

| Split | Count | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Learn to predict difficulty |
| Validation | 200 | Choose a checkpoint and threshold |
| Test | 300 | Compare cost and accuracy |

The test set retains 50 questions on which all four attempts failed. This difference matters when comparing validation and test accuracy.

## 2. How the router works

### 2.1 From labels to a routing decision

We fine-tuned Qwen3.5-0.8B on 800 pairs of questions and difficulty labels. LoRA kept the base weights frozen and trained only the adapter parameters. Given a new question, the model scores each of the four possible labels.

Picking the most likely label would give us only four levels of difficulty. To distinguish questions within a level, the scoring script normalizes the probabilities of the four labels and computes a weighted average[^4].

**Score = 0.00 × P(0.00) + 0.33 × P(0.33) + 0.67 × P(0.67) + 1.00 × P(1.00)**

Scores at or below the threshold go to hy4-flash. Higher scores go to hy4. Raising the threshold sends more questions to hy4-flash.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 1. The router reads the question and calls just one model to answer it.</figcaption></figure>

### 2.2 Choosing a checkpoint and threshold

**Checkpoint.** Given a question hy4-flash missed on its first attempt and one it got right, the router should score the missed question higher. We use AUC to measure how well it ranks such pairs. We keep the checkpoint with the highest validation AUC, breaking ties by lower validation loss[^5].

**Threshold.** We allow accuracy to fall at most one percentage point below using hy4 throughout. On 200 validation questions, that permits two fewer correct answers. We combine the distinct validation scores with a grid from 0 to 1 in steps of 0.05. We replay the answers at each candidate threshold and keep the lowest-cost option that meets the accuracy requirement.

### 2.3 Offline evaluation

With the checkpoint and threshold fixed, we compare three policies on the 300 test questions. Two use a single model throughout and the third routes each question. The evaluator looks up the chosen model’s **first attempt** and its cost by question ID, so no new calls are needed. Under this scoring rule, the example in Section 1.2 would earn a point despite its difficulty label of 0.67.

We measure savings against the cost of answering every question with hy4. Section 6 considers the cost of training and running the router itself.

## 3. Reproducing the experiment in the desktop app

These steps follow pages 8–24 of the [Router Lab v1.3.2 manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-EN.pdf). The repository includes the data and recorded answers. You’ll train the router in the workbench and ask the agent to evaluate it.

### 3.1 Prepare the training host

Use a Linux host with an NVIDIA driver, Docker, NVIDIA Container Toolkit and `uv`. Allow at least 24 GB of VRAM, about 45 GB of free disk space and 30–60 minutes for initial downloads. On a 32 GB RTX 5090, the English walkthrough took about 7 minutes to train and 11 minutes to evaluate.

### 3.2 Install the app and configure the agent

[Download and install PenguinHarness](https://penguin.ooo/download/). On first launch, click Add an API key to open Models. For DeepSeek, click the gear, choose Group settings, paste your key and save it. Set V4.1 Flash as the agent’s default model.

The agent uses this model to prepare the data, submit jobs and run the evaluation. The GPU fine-tunes Qwen3.5-0.8B.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-en.webp" width="1440" height="911" style="aspect-ratio:1440/911" loading="lazy" alt="DeepSeek group settings with the API key field and Save button" />

### 3.3 Create an agent and install the plugin

For a remote GPU, check that you can sign in over SSH with a key and no password prompt. Open Machines → Add machine → Fill in by hand. Enter the host, user and port, select Key and click Add. Wait for the machine to show Running.

Under Agents, click Create manually. Name the agent LlamaFactory Lab, set its ID to `lf_lab` and choose `my-gpu-server` under Location. For a local GPU, skip the SSH setup and select the local machine.

<div class="my-4 grid items-start gap-4 sm:grid-cols-[773fr_577fr]">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-en.webp" width="773" height="1000" style="aspect-ratio:773/1000" loading="lazy" alt="Adding a machine with an SSH host, user, port and key" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-en.webp" width="577" height="1000" style="aspect-ratio:577/1000" loading="lazy" alt="Creating LlamaFactory Lab with my-gpu-server as its location" />
</div>

Download `penguinharness-use-llamafactory-0.5.0.tgz` from the [plugin release](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.5.0). In Plugins, open the top-right menu and select the training host. Choose Import plugin → File and select the package. Click Install on LlamaFactory and select LlamaFactory Lab.

The screenshots show 0.4.0. Version 0.5.0 adds Ascend NPU support and keeps the same steps for NVIDIA GPUs.

<div class="mx-auto max-w-sm">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-en.webp" width="896" height="716" style="aspect-ratio:896/716" loading="lazy" alt="LlamaFactory 0.4.0 is ready on the SSH host with an Open button for the workbench" />
</div>

### 3.4 Check the GPU and work folder

Open LlamaFactory from App Center. For a remote host, select the instance labeled with the server name under Remote machine apps. Check the GPU, Docker and training image below the message box. If the image is missing, ask the agent to prepare the environment.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-workbench-empty-en.webp" width="1440" height="778" style="aspect-ratio:1440/778" loading="lazy" alt="The New run tab lists two RTX 5090 GPUs, Docker and the LlamaFactory image" />

To use a larger disk, click the gear at the top right, select a folder and click Use this folder. Switch back to the original folder to see previous runs.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-work-folder-en.webp" width="1330" height="940" style="aspect-ratio:1330/940" loading="lazy" alt="Changing the work folder and switching back to a previously used folder" />

### 3.5 Prepare and check the training configuration

Send the request below in New run. If you change the GPU or run name, make the same change in Section 3.8.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Training request for the workbench">Import router_train.json and router_val.json from router-lab/data/llamafactory at tag router-lab-manual-v1.3.2 in https://github.com/Prism-Shadow/penguin-harness-llm-dev. Follow router-lab/configs/train/sweep/s-lora16.yaml to fine-tune Qwen/Qwen3.5-0.8B with LoRA on router_train and validate on router_val. Use only GPU 0 and name the run router-lora-1. Show me the checklist and wait for my confirmation before starting.</figure>

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-agent-working-en.webp" width="1440" height="817" style="aspect-ratio:1440/817" loading="lazy" alt="The agent checks the datasets and prepares the router-lora-1 run in New training" />

The agent registers both datasets and presents a checklist. Compare it with the `s-lora16` configuration[^6]. You can edit each value in place.

| Setting | Reference value |
| :--- | :--- |
| Training / validation | router_train (800) / router_val (200) |
| LoRA targets | All linear layers |
| Rank / alpha / dropout | 16 / 32 / 0.05 |
| Learning rate / epochs | 1e-4 / 3 |
| Batch size per GPU / accumulation steps | 2 / 8 |
| Cutoff | 2,048 tokens |
| Validate and save | Every 25 steps |

On one GPU, each update covers 2 × 8 = 16 questions. That gives 50 updates per epoch and 150 steps over 3 epochs.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-en.webp" width="860" height="1000" style="aspect-ratio:860/1000" loading="lazy" alt="Run checklist with GPU 0, LoRA, 3 epochs, batch size 2 and 8 gradient accumulation steps" />

### 3.6 Start training

Click Confirm and start training. When the checklist locks, click Started training router-lora-1 at the bottom. You can also find the run under Tasks after closing the chat.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-en.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="The Started training router-lora-1 link appears at the bottom of the confirmed checklist" />

Open Curves. Training loss appears first. The first validation point appears after the check at step 25 finishes.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-task-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Step 22 of 150 with a training loss curve on the left and no validation points yet" />

### 3.7 Diagnose errors and read the loss curves

If training fails, click Let AI look at it on the task page. In this example the agent traced the error to the template name `qwen3_5x` in the log. It restored `qwen3_5`. Check the corrected settings and click Confirm and start training again.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-diagnose-en.webp" width="1440" height="649" style="aspect-ratio:1440/649" loading="lazy" alt="The failed task reports an unknown qwen3_5x template and the agent presents the corrected checklist" />

Open Curves when training finishes. Training loss fell fastest in the first 20 steps. Validation loss rose briefly at step 75 before falling again. If validation loss keeps rising while training loss falls, check for overfitting.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />

### 3.8 Evaluate the run

Start a new conversation with LlamaFactory Lab in an empty folder. **The evaluation script keeps the selected checkpoint and deletes the others.** Back up the output folder first if you need all of them.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Evaluation request for the agent">Fetch https://github.com/Prism-Shadow/penguin-harness-llm-dev at tag router-lab-manual-v1.3.2 into this folder. Find the workbench output for router-lora-1. Use GPU 0 and run router-lab/scripts/04_evaluate.sh with router-lab/configs/train/sweep/s-lora16.yaml. Choose a checkpoint and threshold on the 200 validation questions, then evaluate all 300 test questions. Compare the checkpoint, validation AUC, threshold, accuracy, answer cost and savings with s-lora16 in router-lab/results/sweep.json. Tell me where you saved the report.</figure>

The screenshot compares the workbench run `router-lora-1` with the published reference `s-lora16`. Even with identical settings, the two runs can select different checkpoints and thresholds.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The English workbench run selected checkpoint 150 and the published s-lora16 run selected checkpoint 125" />

### 3.9 Compare learning rates (optional)

On the `router-lora-1` task page, click RSI self-evolution and then Start. Let the agent change only the learning rate for two rounds. In the English manual, the original rate of `1e-4` gave the lowest validation loss at 0.1647. The two trials with `5e-5` and `2e-4` reached 0.1684 and 0.1687 respectively.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The baseline learning rate of 1e-4 gave a lower validation loss than either 5e-5 or 2e-4" />

If a trial lowers validation loss, repeat Section 3.8 to check whether accuracy and cost improve.

## 4. Results

### 4.1 Why the validation threshold was 0.192046

We use the published `s-lora16` run for the analysis below. Of six checkpoints, step 125 had the highest validation AUC at 0.688. Using hy4 throughout validation cost CNY 8.27 for 172 correct answers. Allowing two fewer meant the router had to get at least 170 right.

Of the 219 candidates, **0.192046** was the cheapest threshold that met this requirement. It sent 58 questions to hy4-flash and 142 to hy4, getting 170 right for CNY 6.43. The next threshold, 0.192716, saved a further CNY 0.13 but got only 169 right[^7].

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 2. Each point represents a routing policy. Switch thresholds to see how cost and accuracy change relative to the dashed line at 170 correct answers.</figcaption></figure>

### 4.2 Which questions did each model get right?

On the same 300 test questions, hy4-flash got 182 right and hy4 got 217 right. That difference of 35 hides two groups. Only hy4 got 61 questions right, and only hy4-flash got another 26 right[^8].

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 3. Rows show the first attempt by hy4-flash and columns show the first attempt by hy4. Select a cell to compare costs for those questions.</figcaption></figure>

For the 156 questions both models answered correctly, hy4-flash cost CNY 0.03 and hy4 cost CNY 3.48. On the 57 questions both missed, hy4 cost CNY 5.59.

Using unrounded totals for all 300 questions, the bill for hy4 was about 345 times that of hy4-flash. A million uncached input tokens cost CNY 3 for hy4 and CNY 0.25 for hy4-flash. Output cost CNY 9 and CNY 1 per million tokens respectively. Answer length mattered even more. Across [all 1,500 questions](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/stats.json), hy4 averaged 5,439 output tokens per call including reasoning, compared with 83 for hy4-flash.

### 4.3 What routing cost and how well it worked

The router’s test AUC was 0.711. At the validation threshold, it sent 88 questions to hy4-flash and 212 to hy4. Together they answered 212 correctly, for 70.7% accuracy. Compared with using hy4 throughout, **the bill fell from CNY 14.76 to CNY 12.20, a 17.4% saving at the cost of five correct answers**[^9].

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 4. All three policies use the same recorded answers. Routing got 30 more right than hy4-flash alone and saved CNY 2.56 against hy4 alone.</figcaption></figure>

Why did moving 29.3% of the questions save only 17.4%? Those 88 questions were already relatively cheap for hy4. They averaged CNY 0.029 each, below the overall mean of CNY 0.049. Using hy4-flash brought their total cost down from CNY 2.574 to CNY 0.013.

### 4.4 Comparing 14 training runs

The repository compares fine-tuning methods, prediction targets and hyperparameters. Each run used its own validation threshold on the same test questions[^10].

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 5. Each point is one training run. Lower costs are to the left and more correct answers are toward the top. Select a run to see its numbers.</figcaption></figure>

The full fine-tune `base-1` got four more questions right than `s-lora16` for CNY 0.40 less. The highest validation AUC, 0.741, came from `b1-l64-lr5e5-e5`. Its target was whether hy4-flash missed at least one of three attempts. Both this run and the reference got 212 right, yet their savings were 20.9% and 17.4%. Two routers can earn the same score while sending different questions to the expensive model.

The [full results](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md) also include two comparisons that require knowing the answers in advance. Oracle knows whether hy4-flash gets the first attempt right and reaches 81.0% accuracy. Ceiling uses the observed error rate over three attempts and reaches 75.3%. Both are offline comparisons.

## 5. Individual routing decisions

### 5.1 One predicted label, two different decisions

Taking only the most likely label would assign 0.00 to 299 of the 300 test questions. Figure 6 shows two examples from MATH-500[^11].

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-en-title"><title id="router-lab-two-routes-en-title">Two questions routed at the same threshold</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">Simplify 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">Score 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">Find hyperbola parameters</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">Score 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>Simplify 3/√27</li><li>Score 0.074</li><li>hy4-flash</li><li>Find hyperbola parameters</li><li>Score 0.319</li><li>hy4</li></ol><figcaption>Figure 6. With a threshold of 0.192046, the radical goes to hy4-flash and the hyperbola goes to hy4.</figcaption></figure>

For the question asking for the simplified form of 3/√27, the probability of 0.00 was 88.1%, giving a weighted score of 0.074. For a question about finding a hyperbola’s parameters from its foci and a distance difference, the probability of 0.00 was 57.6% and the score was 0.319. Both models simplified the radical correctly. Only hy4 solved the hyperbola problem.

### 5.2 Where the router lost five points

Of the 88 questions sent to hy4-flash, both models got 61 right and both missed 10. Switching models on those groups saved CNY 0.97 and CNY 0.63 respectively. The other 17 changed the score. Eleven correct answers became mistakes and six mistakes became correct answers.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 7. Each cell represents one question, ordered by increasing score. Select Last 7 to inspect the questions closest to the threshold.</figcaption></figure>

Among the first 81 questions, six gains canceled out six losses. The last seven scored between 0.186908 and 0.191345. Only hy4 got five of them right. The other two had the same outcome either way.

One Big-Math question gives polar coordinates A(2, π/3) and B(5, 5π/6) and asks for the area of triangle AOB. The angle at the origin is π/2, so the area is 2 × 5 ÷ 2 = 5. The router gave it a score of 0.186908. The first answer from hy4-flash was 5√3/2, and its next two attempts were wrong too.

A question about someone’s age scored 0.188166. The correct answer was 10. The three answers from hy4-flash were 11, 10 and 10. Its only mistake happened to come on the first attempt, the one we counted.

The one-point limit on validation became a drop of about 1.7 percentage points on the test set. Lowering the threshold after seeing these answers would tune it on test data. We kept the original threshold of 0.192046.

### 5.3 Where the savings came from

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. Questions sent to hy4-flash, money saved and net change in correct answers by source, relative to using hy4 throughout.</figcaption></figure>

Big-Math had the most switches at 36, saving CNY 0.36. Switching just 26 WebInstruct questions saved CNY 1.55, about 60% of all savings. To estimate savings, check the original token usage of the questions that switch models.

## 6. Discussion and limitations

### 6.1 Why disable thinking on hy4-flash?

With thinking enabled on both models, first-attempt accuracy in a 150-question pilot was 88.0% for hy4-flash and 80.7% for hy4. On just five questions, hy4-flash missed at least one of its three attempts while hy4 answered correctly. Disabling thinking on hy4-flash reduced its first-attempt accuracy to 64.0% and raised that count to 45. It still got 81 right on all three attempts[^12].

The second pairing gave us two groups to distinguish. The pilot shared 30 questions with the test set. We did not evaluate hy4-flash with thinking on across all 300 questions, so we cannot tell whether routing beats that alternative.

### 6.2 Why savings varied across runs

<figure class="post-figure" data-figure="training-runs" data-widget="router-lab-runs"><figcaption>Figure 9. The reference and two reruns from the Chinese manual. Blue bars show the share sent to hy4-flash and green bars show cost savings.</figcaption></figure>

The same settings produced routers that sent 88, 66 and 50 questions to hy4-flash, saving 17.4%, 10.5% and 6.9% respectively[^13]. One additional error on 200 validation questions costs half a percentage point. Small changes in the ranking near the threshold can rule out a previously viable policy.

The English screenshot in Section 3.8 shows a separate workbench run that saved 10.7%.

### 6.3 How much can the router itself cost?

The reference run saved CNY 2.56 over 300 questions, or about **CNY 0.0085 per question**. Even if five fewer correct answers are acceptable, the combined cost of labeling, training and running the router must average less than that per request for the system to save money.

To repeat this experiment on your own workload, have both models answer the same requests with clear acceptance criteria. Record correctness and cost per request, choose a threshold for the error rate you can tolerate, and examine the cases where switching models turns a correct answer into a mistake.

[^1]: [Dataset sources, labels and stratified sampling](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md)

[^2]: [Model settings and sample counts](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answer.json)

[^3]: [Recorded answers, usage and cost](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)

[^4]: [Scoring the four candidate labels](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py)

[^5]: [Checkpoint selection and evaluation](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/scripts/04_evaluate.sh)

[^6]: [Reference training configuration](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml)

[^7]: [All 219 validation thresholds](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json)

[^8]: [First attempts on the 300 test questions](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/outcomes_test.jsonl)

[^9]: [Test metrics by policy](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.test.json)

[^10]: [Settings and results for all 14 runs](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.json)

[^11]: [Reference predictions by question](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/s-lora16.jsonl)

[^12]: [Pilot runs on the same 150 questions](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab/results/pilots)

[^13]: [Three runs in the Chinese manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/manual/src/slides/zh-CN/your-run.json)
