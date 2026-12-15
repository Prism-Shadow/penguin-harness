---
title: "Training a 0.8B router to choose between language models with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "Fine-tune Qwen3.5-0.8B on 800 questions in the PenguinHarness desktop app. Learn how to label difficulty, choose a routing threshold and compare costs and accuracy on 300 test questions."
---

This article shows how to use the LlamaFactory plugin in PenguinHarness 0.2.22 to fine-tune Qwen3.5-0.8B as a router. A lightweight model can often handle a straightforward question, while a harder problem may benefit from more reasoning. We used LoRA to train the router to choose between hy4-flash (No-Think) and hy4 (default thinking mode) based on the question alone. We wanted to know how much we could reduce the cost of answering questions while keeping accuracy close to that of hy4. We cover the data, the routing rule and the steps to reproduce the experiment in the desktop app, then examine the results question by question.

## 1. Building and labeling the dataset

### 1.1 Question sources

Router Lab draws 1,500 questions from six public datasets. Each has a reference answer that we can check automatically against a choice, a number or a short answer.

| Source | Questions | Share |
| :--- | ---: | ---: |
| SuperGPQA | 450 | 30% |
| WebInstruct | 345 | 23% |
| Big-Math | 300 | 20% |
| MMLU-Pro | 225 | 15% |
| MATH-500 | 150 | 10% |
| AIME 2025 | 30 | 2% |

### 1.2 Labeling difficulty from mistakes

For each question, hy4-flash made three independent attempts with thinking off. We also recorded one answer from hy4 with its default thinking setting, giving us 6,000 attempts in total. The router predicts how likely hy4-flash is to miss a question, so **the difficulty label is the fraction of its three attempts that were wrong**.

| Mistakes | Label | All questions | In test set |
| ---: | ---: | ---: | ---: |
| 0 | 0.00 | 799 | 160 |
| 1 | 0.33 | 113 | 23 |
| 2 | 0.67 | 113 | 23 |
| 3 | 1.00 | 475 | 94 |

One MATH-500 training question defines a ★ b = 9a + 2b − ab + 5 and asks for 5 ★ 1. The three answers from hy4-flash were 47, 37 and 37. Only the first was correct, so the label is 2 ÷ 3 ≈ 0.67.

### 1.3 How we split the questions

We grouped the 1,500 questions by source, the number of times hy4-flash got the question right, and whether hy4 got it right. This gave us 40 groups. We sampled about 20% of each group at random to keep the mix of questions in the test set close to the original mix.

For example, on 110 MATH-500 questions, hy4-flash got all three attempts right and hy4 also answered correctly. We drew 22 of those questions for the test set. For fractional quotas, we rounded down first, then gave the remaining slots to groups with the largest fractional remainders until we had 300 questions.

Of the 1,200 questions left, 200 had four wrong answers, so neither choice would earn a point. We set those aside and grouped the remaining 1,000 by source and the number of correct hy4-flash answers. We sampled 200 for validation and kept 800 for training.

| Split | Count | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Learn to predict difficulty |
| Validation | 200 | Choose a checkpoint and threshold |
| Test | 300 | Compare cost and accuracy |

We drew the test set before filtering. It still contains 50 questions where all four attempts failed.

## 2. How the router works

### 2.1 From labels to a routing decision

We fine-tuned Qwen3.5-0.8B on 800 pairs of questions and difficulty labels. LoRA kept the base weights frozen and trained only the adapter parameters. Given a new question, the model scores each of the four possible labels.

Picking the most likely label would give us only four levels of difficulty. To distinguish questions within a level, the scoring script normalizes the probabilities of the four labels and computes a weighted average.

**Score = 0.00 × P(0.00) + 0.33 × P(0.33) + 0.67 × P(0.67) + 1.00 × P(1.00)**

A higher score means hy4-flash is more likely to get the question wrong. The router sends questions scoring at or below a cutoff, called the **threshold**, to hy4-flash. It sends the rest to hy4.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 1. The router reads the question and calls just one model to answer it.</figcaption></figure>

### 2.2 Choosing a checkpoint and threshold

Each saved version of the router is a checkpoint. We compare checkpoints on 200 validation questions. Can the router give a higher score to a question hy4-flash missed on its first attempt than to one it got right? AUC measures how well it ranks those pairs. We keep the checkpoint with the highest validation AUC, breaking ties by lower validation loss.

One validation question asks how many ways eight people can sit around a round table if three specific people must sit together. Rotations count as the same seating. The router gives this question a score of about **0.18**.

- At a threshold of **0.15**, the score is above the cutoff. The question goes to hy4.
- At **0.20**, the score is below the cutoff. The question goes to hy4-flash.

Raising the threshold sends more questions to hy4-flash. We want to minimize the total cost while limiting the drop in accuracy.

1. Allow **at most two fewer correct answers** than hy4 alone on the 200 validation questions. This amounts to one percentage point of accuracy.
2. Try thresholds from 0 to 1 in steps of 0.05, plus finer cutoffs drawn from the actual validation scores. For each threshold, count correct answers and add up the cost across all 200 questions.
3. Discard any policy that falls short. Of those left, keep the one with the **lowest answer cost**.

### 2.3 Why we can evaluate offline

On the seating question, both models gave the correct answer, 720, on their first attempt. Raising the threshold from 0.15 to 0.20 still earns one point. The cost we count drops from about CNY 0.013 for hy4 to CNY 0.00013 for hy4-flash.

This is **offline evaluation**. The router still reads and scores each question. Once it chooses a model, we look up that model’s recorded answer and cost. We can compare thresholds without asking either model to answer again.

We used three attempts to estimate how often hy4-flash makes a mistake. In practice, a request gets one answer. Counting only the **first attempt** reflects that and keeps the answers consistent across policies.

With the threshold fixed, we compare three policies on the 300 test questions. We use hy4-flash throughout, use hy4 throughout, or let the router choose. We measure savings against hy4 alone and account for the router’s own costs separately.

## 3. Reproducing the experiment in the desktop app

We train the router on an NVIDIA GPU using the PenguinHarness desktop app. The [Router Lab repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev) includes the training data, recorded answers and evaluation scripts.

### 3.1 What you’ll need

- A **Linux machine with an NVIDIA GPU**. Use your own computer or connect to a remote Linux server over SSH. We recommend at least 24 GB of GPU memory and 45 GB of free disk space.
- **NVIDIA drivers, Docker and NVIDIA Container Toolkit** on the training machine so the container can use the GPU. Install `uv` as well so the evaluation script can set up its Python environment.
- A **model API key** for the agent to prepare data, configure training and run the evaluation. Fine-tuning runs on the GPU.

Allow 30–60 minutes for the initial downloads. Once the container image and model are in place, a full training run takes about 10 minutes and evaluation takes a few more.

### 3.2 Install the app and configure the agent

[Download and install PenguinHarness](https://penguin.ooo/download/). On first launch, click Add an API key to open Models. For DeepSeek, click the gear, choose Group settings, paste your key and save it. Set V4.1 Flash as the agent’s default model.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-en.webp" width="1440" height="911" style="aspect-ratio:1440/911" loading="lazy" alt="DeepSeek group settings with the API key field and Save button" />

### 3.3 Create an agent and install the plugin

For a remote GPU, check that you can sign in over SSH with a key and no password prompt. Open Machines → Add machine → Fill in by hand. Enter the host, user and port, select Key and click Add. Wait for the machine to show Running.

Under Agents, click Create manually. Name the agent LlamaFactory Lab, set its ID to `lf_lab` and choose `my-gpu-server` under Location. For a local GPU, skip the SSH setup and select the local machine.

<div class="my-4 grid items-start gap-4 sm:grid-cols-[773fr_577fr]">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-en.webp" width="773" height="1000" style="aspect-ratio:773/1000" loading="lazy" alt="Adding a machine with an SSH host, user, port and key" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-en.webp" width="577" height="1000" style="aspect-ratio:577/1000" loading="lazy" alt="Creating LlamaFactory Lab with my-gpu-server as its location" />
</div>

Download `penguinharness-use-llamafactory-0.5.0.tgz` from the [plugin release](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.5.0). In Plugins, open the top-right menu and select the training host. Choose Import plugin → File and select the package. Click Install on LlamaFactory and select LlamaFactory Lab.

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

The agent registers both datasets and presents a checklist. Compare it with the `s-lora16` configuration. You can edit each value in place.

| Setting | Reference value |
| :--- | :--- |
| Training / validation | router_train (800) / router_val (200) |
| LoRA targets | All linear layers |
| Rank / alpha / dropout | 16 / 32 / 0.05 |
| Learning rate / epochs | 1e-4 / 3 |
| Batch size per GPU / accumulation steps | 2 / 8 |
| Cutoff | 2,048 tokens |
| Validate and save | Every 25 steps |

On one GPU, each update covers 2 × 8 = 16 questions. That gives 50 updates per epoch and 150 steps over 3 epochs. With 16 GB of GPU memory, try a batch size of 1 and 16 accumulation steps to keep 16 questions per update.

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

On the `router-lora-1` task page, click RSI self-evolution and then Start. Let the agent change only the learning rate for two rounds. In the run shown here, the original rate of `1e-4` gave the lowest validation loss at 0.1647. The two trials with `5e-5` and `2e-4` reached 0.1684 and 0.1687 respectively.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The baseline learning rate of 1e-4 gave a lower validation loss than either 5e-5 or 2e-4" />

If a trial lowers validation loss, repeat Section 3.8 to check whether accuracy and cost improve.

## 4. Results

### 4.1 Why we chose 0.192046

We’ll use the published `s-lora16` run to read the results. Of the six checkpoints, step 125 had the highest validation AUC (0.688). We used it to score the 200 validation questions.

Using hy4 throughout cost CNY 8.27 and gave 172 correct answers. Allowing two fewer correct answers sets the minimum at **170 out of 200**.

Each point in Figure 2 represents a threshold. Points farther left cost less. Higher points have more correct answers. **Find the leftmost point on or above the dashed line.** Of the 219 thresholds we tried, that point gives the lowest cost that meets the target.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 2. Switch thresholds to move the blue point. The dashed line marks 170 correct answers.</figcaption></figure>

Select **0.192046**. The router sends 58 questions to hy4-flash and 142 to hy4. Together they get 170 right for CNY 6.43. Now select **0.20**. The cost falls to CNY 6.08, but only 166 answers are correct. That saves another CNY 0.35 and leaves us four short of the target.

### 4.2 Which questions did each model get right?

On the 300 test questions, hy4 got 217 right and hy4-flash got 182 right. Figure 3 shows where the 35-question gap came from. Only hy4 got 61 questions right, while only hy4-flash got another 26 right.

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 3. Rows show the first attempt by hy4-flash and columns show the first attempt by hy4. Select a cell to compare costs for those questions.</figcaption></figure>

Select **156** in the top left. Both models answered all of these questions correctly. They cost CNY 3.48 with hy4 and CNY 0.03 with hy4-flash. If the router could spot those questions in advance, it could save most of that cost without losing a point.

Across all 300 questions, hy4 cost about 345 times as much as hy4-flash, based on unrounded charges. Two factors explain the gap.

- A million uncached input tokens cost CNY 3 for hy4 and CNY 0.25 for hy4-flash. A million output tokens cost CNY 9 and CNY 1 respectively.
- Across all 1,500 questions, hy4 averaged 5,439 output tokens per answer, including reasoning. The average for hy4-flash was 83.

### 4.3 How much did routing save, and at what cost to accuracy?

At the fixed threshold of 0.192046, hy4-flash got 67 of its 88 questions right. On the other 212 questions, hy4 got 145 right. Together they answered 212 of 300 correctly, or 70.7%. The router’s test AUC was 0.711.

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>Figure 4. All three policies use the same recorded answers. Routing got 30 more right than hy4-flash alone and saved CNY 2.56 against hy4 alone.</figcaption></figure>

Compared with using hy4 throughout, **answer costs fell from CNY 14.76 to CNY 12.20, a 17.4% saving, with five fewer correct answers**.

Why did switching 29.3% of questions save only 17.4%? Those 88 questions were already relatively cheap for hy4. Their cost fell from CNY 2.574 with hy4 to CNY 0.013 with hy4-flash. The bill for the other 212 questions stayed the same.

### 4.4 How training choices affect the results

For each of the 14 runs, we chose a threshold on the validation set and evaluated it on the same 300 test questions. Figure 5 uses the same axes as Figure 2. Here each point represents a training run.

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>Figure 5. Select a point or choose a run from the menu to compare costs and correct answers across 14 runs.</figcaption></figure>

Select these two runs to compare them with `s-lora16`.

- The full fine-tune, `base-1`, got 216 right for CNY 11.80. That’s four more correct answers for CNY 0.40 less.
- `b1-l64-lr5e5-e5` matched the reference run at 212 correct answers and cost CNY 11.67. Savings relative to hy4 alone rose from 17.4% to 20.9%.

## 5. Individual routing decisions

### 5.1 Why two questions with the same top label went to different models

For 299 of 300 test questions, the most likely label was 0.00. The two math problems in Figure 6 share that label, yet the router gave them very different scores.

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-en-title"><title id="router-lab-two-routes-en-title">Two questions routed at the same threshold</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">Simplify 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">Score 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">Find hyperbola parameters</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">Score 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>Simplify 3/√27</li><li>Score 0.074</li><li>hy4-flash</li><li>Find hyperbola parameters</li><li>Score 0.319</li><li>hy4</li></ol><figcaption>Figure 6. With a threshold of 0.192046, the radical goes to hy4-flash and the hyperbola goes to hy4.</figcaption></figure>

- **Simplify 3/√27.** The router gave label 0.00 an 88.1% probability. The weighted score of 0.074 put the question below the threshold, so it went to hy4-flash. Both models got it right.
- **Find a hyperbola parameter.** Label 0.00 had a probability of 57.6%, leaving over 40% for the other three labels. The weighted score of 0.319 put the question above the threshold. It went to hy4, the only model to get it right.

### 5.2 Where the five lost points came from

Look at the 88 questions that switched to hy4-flash. Both models got 61 right and both missed 10. Switching made no difference to the score on those 71 questions.

Of the remaining 17 answers, 11 changed from right to wrong and six from wrong to right. **Eleven losses and six gains left us five points down.**

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 7. Each cell represents one question, ordered by increasing score. Select Last 7 to inspect the questions closest to the threshold.</figcaption></figure>

Figure 7 sorts these questions by increasing score. Across the first 81, six losses and six gains canceled out. Select Last 7 to see the questions closest to the threshold. Only hy4 got five of these right. The other two scored the same either way.

One question asked for an age. Its score of 0.188 was just below the threshold, so the router picked hy4-flash. The correct answer was 10. The three answers were 11, 10 and 10. Only the first counted, so we lost one point.

Five fewer correct answers out of 300 meant a drop of about 1.7 percentage points. The one-point limit in Section 2.2 applies when choosing a threshold on validation questions. The drop can be larger on new questions.

### 5.3 Which questions saved the most?

Big-Math had the most switches in Figure 8, with 36 questions saving CNY 0.36. Just 26 WebInstruct questions saved CNY 1.55, about 60% of the total.

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>Figure 8. The last column shows how many more or fewer questions the router got right compared with using hy4 throughout.</figcaption></figure>

That’s about CNY 0.06 saved per WebInstruct question switched, compared with CNY 0.01 for Big-Math. Each switch saved about six times as much on WebInstruct.

## 6. Discussion and limitations

### 6.1 Why disable thinking on hy4-flash?

We ran a pilot on 150 questions. With thinking enabled on both models, first-attempt accuracy was 88.0% for hy4-flash and 80.7% for hy4. On just five questions, hy4-flash missed at least one of its three attempts and hy4 got the answer right.

Disabling thinking on hy4-flash lowered its first-attempt accuracy to 64.0% and raised that count to 45. There were still 81 questions it got right all three times. This gave us more examples to test whether the router could distinguish reliable answers from likely errors.

The pilot shared 30 questions with the test set. We didn’t evaluate hy4-flash with thinking enabled on all 300 test questions, so we can’t tell whether it would offer better value than routing.

### 6.2 Why did savings fall when we retrained the router?

We trained three times with the same settings. The reference run sent 88 questions to hy4-flash and saved 17.4%. The two reruns sent 66 and 50, saving 10.5% and 6.9% respectively.

<figure class="post-figure" data-figure="training-runs" data-widget="router-lab-runs"><figcaption>Figure 9. Three runs with identical settings. Blue bars show the share sent to hy4-flash and green bars show the share of answer costs saved.</figcaption></figure>

Retraining can change scores and reorder questions near the threshold. If a policy gets exactly 170 validation questions right, one more mistake puts it below the target. The next run may have to keep more questions with hy4.

The screenshot in Section 3.8 shows a separate workbench run that saved 10.7%.

### 6.3 Do the savings cover the cost of routing?

The reference run saved CNY 2.56 over 300 questions, or **about CNY 0.0085 per question**. If scoring each question costs CNY 0.01, the router alone would cost CNY 3 for those 300 questions, more than we saved.

To test this on your own workload, have both models answer the same requests with clear grading criteria. Record correctness and cost for each answer. Choose a threshold, then use a separate set of requests to see which answers change from right to wrong. Include labeling, training and routing costs when deciding whether to deploy.
