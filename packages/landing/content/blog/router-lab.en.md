---
title: "Training a 0.8B router to choose between language models with PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "Two models got the same 156 questions right. One cost CNY 0.03, the other CNY 3.48. We fine-tuned Qwen3.5-0.8B in PenguinHarness to predict which questions the cheaper model could handle."
---

We gave `hy4-flash` and `hy4` the same 300 questions. There were 156 questions that both models got right. On those 156 questions alone, `hy4-flash` cost CNY 0.03 with thinking off. With thinking on, `hy4` cost CNY 3.48. Could we spot those questions in advance and send them to the cheaper model?

In [Router Lab](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab), we used the [LlamaFactory plugin](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) in PenguinHarness 0.2.22 to fine-tune Qwen3.5-0.8B with LoRA. We trained it on past attempts at 800 questions. Given only the text of a new question, the small model estimates how likely `hy4-flash` is to get it wrong. It uses that score to choose which model should answer. We call it the router[^1].

We replayed the recorded answers to see what we would have paid. The router sent 88 of the 300 test questions to `hy4-flash` and the other 212 to `hy4`. Compared with using `hy4` throughout, we saved CNY 2.56 on answers, a 17.4% reduction. We also got five fewer questions right, a drop of about 1.7 percentage points in accuracy.

We start with the two sets of answers and explain how we trained the router. Section 3 walks through the two conversations that set up training and evaluation in the desktop workbench. We then examine the 88 questions that switched models to see where the savings and the lost points came from.

## 1. Why we trained a router

We used two configurations from the `hy4` family. We disabled thinking on `hy4-flash` so that it would answer directly and left thinking enabled by default on `hy4`. The table compares their first attempts on the same test questions[^2].

| Model | Correct | Accuracy | CNY |
| :--- | ---: | ---: | ---: |
| hy4-flash | 182 | 60.7% | 0.04 |
| hy4 | 217 | 72.3% | 14.76 |

Using `hy4` for every question bought 35 more correct answers. The unrounded bill was about 345 times as high. The difference in [token prices](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab) explains part of that gap. A million uncached input tokens cost CNY 3 for `hy4` and CNY 0.25 for `hy4-flash`. A million output tokens cost CNY 9 and CNY 1 respectively.

The models also produced very different amounts of text. Across [all 1,500 questions in the dataset](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/stats.json), `hy4` averaged 5,439 output tokens per call, including reasoning. The average for `hy4-flash` was just 83.

The gain of 35 correct answers was a net figure. Matching the two sets of answers by question ID reveals 61 questions that only `hy4` got right and 26 that only `hy4-flash` got right (Figure 1)[^3].

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>Figure 1. The rows show the results for hy4-flash and the columns those for hy4. Select a cell to compare what each model charged for the same set of questions.</figcaption></figure>

The 156 questions in the top left offer a chance to save money without losing a single point. On a new question, though, we have to choose a model before we know which cell it belongs to. By the time we can compare both answers, we have already paid for them.

Choosing a model costs money too. If judging a question costs as much as solving it, the savings disappear. We wanted to see whether a 0.8B model could estimate how likely `hy4-flash` was to make a mistake just by reading the question. Figure 2 shows how a high score sends the question to `hy4`. Section 6 works out how much we can afford to spend on routing.

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>Figure 2. Each question follows one branch. A score at or below the threshold sends it to hy4-flash. A higher score sends it to hy4.</figcaption></figure>

## 2. Data and experimental design

### 2.1 Model settings and pilot results

Why turn off thinking on `hy4-flash`? Before training, we tried several configurations on the same 150 questions. With thinking enabled on both models, first-attempt accuracy was 88.0% for `hy4-flash` and 80.7% for `hy4`. We wanted to know how often paying for `hy4` could help.

For each question, we gave `hy4-flash` three independent attempts. We counted questions where it missed at least once and `hy4` got the answer right. With both models thinking, only 5 questions met that condition. Disabling thinking on `hy4-flash` reduced its first-attempt accuracy to 64.0% and raised that count to 45. It still got 81 questions right on all three attempts[^4].

That pairing gave us two sizable groups to distinguish. The cheaper model handled one reliably, while the other offered a chance to improve accuracy by calling `hy4`.

The pilot helped us pick a pair to study. The 150 questions came from the same pool as the main experiment, and 30 later appeared in the test set. We did not compare routing against always using `hy4-flash` with thinking enabled on the full test set, so we cannot say which of those policies would offer better value.

### 2.2 Data splits and difficulty labels

We took 1,500 questions from SuperGPQA, MMLU-Pro, MATH-500, AIME 2025, Big-Math and WebInstruct. We selected questions that we could grade by matching a choice, number or short answer against a reference. For each question we collected 3 independent attempts from `hy4-flash` and 1 from `hy4`. We labeled difficulty with the fraction of `hy4-flash` attempts that were wrong. Getting just 1 of 3 right gives a label of 0.67.

We first drew a stratified test set of 300 questions by source and the two models' outcomes. Of the remaining questions, 200 defeated `hy4` and all 3 attempts by `hy4-flash`. Switching models could not improve those outcomes, so we left them out of training and validation. We kept such questions in the test set to measure performance on requests that neither model could handle.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune Qwen3.5-0.8B on questions and difficulty labels |
| Validation | 200 | Choose the checkpoint and routing threshold |
| Test | 300 | Compare accuracy and cost after fixing both choices |
| Unused | 200 | All 4 attempts failed and the question was outside the test set |

### 2.3 Turning four labels into a continuous score

LoRA freezes the original weights and trains a small set of additional parameters. We trained the model to predict one of four labels, `0.00`, `0.33`, `0.67` and `1.00`. Taking the single most likely label would leave almost every question tied. In the reference predictions, `0.00` was the most likely label for 299 of the 300 test questions[^5].

The scoring script uses teacher forcing to calculate the probability of each complete label sequence. It normalizes those probabilities across the four candidates and uses them to compute a weighted average of the labels. This expected value preserves differences between questions even when they share the same most likely label[^6].

Figure 3 shows the difference on two questions from MATH-500. For the instruction to simplify 3/√27, the router assigned 88.1% probability to `0.00`, giving a weighted score of 0.074. For a problem asking for a hyperbola's parameters given its foci and a distance difference, the probability of `0.00` fell to 57.6% and the score rose to 0.319. Both models simplified the radical correctly. Only `hy4` solved the hyperbola problem.

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-en-title"><title id="router-lab-two-routes-en-title">Two questions routed at the same threshold</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">Simplify 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">Score 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">Find hyperbola parameters</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">Score 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>Simplify 3/√27</li><li>Score 0.074</li><li>hy4-flash</li><li>Find hyperbola parameters</li><li>Score 0.319</li><li>hy4</li></ol><figcaption>Figure 3. The same router scores both questions. Higher scores favor hy4.</figcaption></figure>

### 2.4 Selecting a checkpoint by validation AUC

Training saves a checkpoint every 25 steps. The evaluation script scores the 200 validation questions at each checkpoint and measures how well the scores separate first-attempt mistakes by `hy4-flash` from correct answers. In a pair containing one of each, the missed question should rank higher. The script keeps the checkpoint with the highest validation AUC, using validation loss to break ties. Step 125 of the 150-step reference run won with a validation AUC of 0.688[^7].

### 2.5 Setting a threshold under an accuracy constraint

We then needed a score above which we would call `hy4`. Questions at or below that threshold go to `hy4-flash`. On the validation set, `hy4` alone got 172 right for CNY 8.27. We allowed a drop of 1 percentage point in accuracy, equivalent to 2 fewer correct answers out of 200.

Combining all validation scores with values from 0 to 1 in steps of 0.05 gave us the 219 distinct thresholds in Figure 4. For each threshold we looked up the selected model's first recorded attempt on each question. We chose the least expensive policy with at least 170 correct answers. At 0.192046 the reference router sent 58 questions to `hy4-flash`. The two answering models got 170 right for CNY 6.43. The next threshold, 0.192716, sent 1 more question to `hy4-flash` and left just 169 correct[^8].

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Figure 4. Choose one of the 5 thresholds above to move the blue dot among the 219 candidates. The dashed blue line marks the target of 170 correct answers.</figcaption></figure>

## 3. Reproducing the experiment in the desktop app

The repository includes the training and validation datasets and the recorded answers from both models. A [LlamaFactory](https://github.com/hiyouga/LlamaFactory) run requires registering those datasets, preparing a configuration and passing the output to the evaluator. We’ll use two conversations in PenguinHarness. The first prepares the training run and the second evaluates the resulting router[^9].

### 3.1 Prepare the training host

Use a Linux host with NVIDIA drivers, Docker, NVIDIA Container Toolkit and `uv`. We recommend at least 24 GB of VRAM and about 45 GB of free disk space. The manual uses an RTX 5090 with 32 GB of VRAM. Allow 30 to 60 minutes for the initial downloads. With the model and image cached, the English walkthrough took about 7 minutes to train and 11 minutes to evaluate.

### 3.2 Configure the agent’s model

Install the [PenguinHarness desktop app](https://penguin.ooo/download/). Under Models, click the gear next to DeepSeek, open Group settings, paste your API key and save it. In the manual we chose DeepSeek V4.1 Flash as the default model for the agent. It handles files, starts jobs and runs the evaluation script. Qwen3.5-0.8B is the model we fine-tune on the GPU.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-en.webp" width="1440" height="911" style="aspect-ratio:1440/911" loading="lazy" alt="DeepSeek group settings with the API key field and Save button" />

### 3.3 Connect the host and install the plugin

For a remote GPU, open Machines and click Add machine. Enter the SSH host, user and port, then choose how to sign in. We named our machine `my-gpu-server`. Use your server’s address in the Host field.

Once the machine is running, go to Agents, click Create manually and select that machine under Location. We named the agent LlamaFactory Lab and gave it the ID `lf_lab`. If the GPU is on your computer, skip the SSH setup and choose the local machine when creating the agent.

<div class="my-4 grid items-start gap-4 sm:grid-cols-[773fr_577fr]">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-en.webp" width="773" height="1000" style="aspect-ratio:773/1000" loading="lazy" alt="Adding a machine with an SSH host, user, port and key" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-en.webp" width="577" height="1000" style="aspect-ratio:577/1000" loading="lazy" alt="Creating LlamaFactory Lab with my-gpu-server as its location" />
</div>

Download `penguinharness-use-llamafactory-0.4.0.tgz` from the [LlamaFactory 0.4.0 release](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0). In the top right of Plugins, select the training host. Choose Import plugin, upload the file and install LlamaFactory on the agent you just created. Once the dialog says “Added to LlamaFactory Lab”, click Open. You can return to the workbench later from App Center.

<div class="mx-auto max-w-sm">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-en.webp" width="896" height="716" style="aspect-ratio:896/716" loading="lazy" alt="LlamaFactory 0.4.0 is ready on the SSH host with an Open button for the workbench" />
</div>

### 3.4 Check the GPU and work folder

To reopen the workbench on a remote machine, open Remote machine apps in App Center and choose LlamaFactory on `my-gpu-server`. Check the line below the message box for the GPU, Docker and the training image. The example shows two RTX 5090s. We use only the first one. If the image is missing, click Let AI prepare it and wait for the checks to pass.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-workbench-empty-en.webp" width="1440" height="778" style="aspect-ratio:1440/778" loading="lazy" alt="The New run tab lists two RTX 5090 GPUs, Docker and the LlamaFactory image" />

If the system disk is short on space, click the gear in the top right, choose a work folder on a larger disk and click Use this folder. Earlier runs stay in their original folder. Switch back to see them again.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-work-folder-en.webp" width="1330" height="940" style="aspect-ratio:1330/940" loading="lazy" alt="Changing the work folder and switching back to a previously used folder" />

### 3.5 Ask the agent to prepare the run

Paste this request into New run, change the GPU number if needed and click Send.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Training request for the workbench">Import router_train.json and router_val.json from router-lab/data/llamafactory at tag router-lab-manual-v1.3 of https://github.com/Prism-Shadow/penguin-harness-llm-dev. Follow router-lab/configs/train/sweep/s-lora16.yaml to fine-tune Qwen3.5-0.8B with LoRA for 3 epochs on GPU 0 only. Validate and save every 25 steps. Name the run router-lora-1 and show me the checklist for approval before you start training.</figure>

The agent fetches `router_train.json` and `router_val.json` from the experiment repository, registers the datasets and prepares a checklist using the `s-lora16` recipe[^10].

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-agent-working-en.webp" width="1440" height="817" style="aspect-ratio:1440/817" loading="lazy" alt="The agent checks the datasets and prepares the router-lora-1 run in New training" />

Check that the run uses 800 questions for training and a separate 200 for validation. The recipe calls for LoRA rank 16, alpha 32, dropout 0.05 and a learning rate of `1e-4`. On one GPU, each batch contains 2 questions. Accumulating 8 batches per update gives 16 questions per step. That works out to 50 steps per epoch, or 150 over 3 epochs. If the step count looks off, check the GPU count, batch size and gradient accumulation settings.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-en.webp" width="877" height="1000" style="aspect-ratio:877/1000" loading="lazy" alt="Run checklist with GPU 0, LoRA, 3 epochs, batch size 2 and 8 gradient accumulation steps" />

### 3.6 Start training and read the curves

Click Confirm and start training. The checklist becomes read-only. Follow the Started training router-lora-1 link at the bottom. If you close the conversation, the run is also listed under Tasks in the top left.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-en.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="The Started training router-lora-1 link appears at the bottom of the confirmed checklist" />

On the Curves tab, training loss is already falling, but the chart on the right is still empty. Validation runs every 25 steps, so the first point appears only when the first evaluation finishes.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-task-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Step 22 of 150 with a training loss curve on the left and no validation points yet" />

By step 150, the validation chart has six points. Training loss fell fastest over the first 20 steps and then leveled off. Validation loss rose slightly at step 75 before falling again. Watch for overfitting if it rises for several checks in a row while training loss keeps falling.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-en.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="Completed training and validation curves, with a brief rise in validation loss at step 75" />

### 3.7 Diagnose a failed run

If training stops at launch, click Let AI look at it on the failed task. To test this, we deliberately typed `qwen3_5x` as the template name. The agent traced the error to the extra `x` in the log, restored `qwen3_5` and returned a checklist with the original datasets and training settings for us to confirm.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-diagnose-en.webp" width="1440" height="649" style="aspect-ratio:1440/649" loading="lazy" alt="The failed task reports an unknown qwen3_5x template and the agent presents the corrected checklist" />

### 3.8 Evaluate all 300 test questions

Open a fresh chat with LlamaFactory Lab in an empty folder. If you renamed the task, use the same name in the request below. The evaluator keeps only the checkpoint it selects by validation AUC. Back up the training output first if you need the others.

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="Evaluation request for the agent">Get https://github.com/Prism-Shadow/penguin-harness-llm-dev at tag router-lab-manual-v1.3 in the current folder and locate the output of the workbench run router-lora-1. Use the training GPU and the Router Lab s-lora16 evaluation procedure. Select a checkpoint and threshold on the 200 validation questions, then evaluate all 300 test questions. Show this run alongside the published s-lora16 results with the checkpoint step, validation AUC, threshold, correct answers, accuracy, answer cost and savings. Tell me where the report is saved.</figure>

The English manual shows a different workbench run from the Chinese manual. In the screenshot, `router-lora-1` selected step 150, answered 215 of 300 questions correctly and saved 10.7%. The published `s-lora16` run selected step 125, answered 212 correctly and saved 17.4%. The last row helps explain the difference. This workbench run sent 75.3% of questions to the more expensive model, compared with 70.7% in the published run.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-en.webp" width="1385" height="1000" style="aspect-ratio:1385/1000" loading="lazy" alt="The English workbench run selected checkpoint 150 and the published s-lora16 run selected checkpoint 125" />

### 3.9 Compare learning rates on the task page

On the task page, we selected RSI self-evolution and clicked Start and let the agent vary only the learning rate for two rounds. In [this run](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/en/a-retrain-compare.json), the baseline at `1e-4` reached a minimum validation loss of 0.1647. Halving the rate to `5e-5` raised that loss to 0.1684. Doubling the original rate to `2e-4` gave 0.1687. The two trials took about 14 minutes and the baseline still had the lowest loss. If a trial does lower the loss, run the routing evaluation again to see how accuracy and cost change.

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-en.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="The baseline learning rate of 1e-4 gave a lower validation loss than either 5e-5 or 2e-4" />

## 4. Results and comparisons

### 4.1 Cost and accuracy under three policies

We used the same recorded answers for all three policies. Each single-model policy uses that model’s first attempt on every question. For the routing policy, we look up the first attempt of the model the router chose. This keeps the answer and its cost fixed every time a policy chooses the same model for the same question[^11].

The reference router sent 212 questions to `hy4` and 88 to `hy4-flash`. Together they got 212 right, reaching 70.7% accuracy for CNY 12.20. Compared with using `hy4` throughout, the router saved CNY 2.56 and lost 5 correct answers.

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-en-title"><title id="router-lab-test-cost-en-title">Correct answers and cost for three policies on 300 test questions</title><text class="fig-title" x="4" y="19" text-anchor="start">Policy</text><text class="fig-title" x="115" y="19" text-anchor="start">Correct / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">Cost (CNY)</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.76</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">LoRA router</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.20</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.04</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>Policy</li><li>Correct / 300</li><li>Cost (CNY)</li><li>hy4</li><li>217   (72.3%)</li><li>14.76</li><li>LoRA router</li><li>212   (70.7%)</li><li>12.20</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.04</li></ol><figcaption>Figure 5. Routing got 30 more right than hy4-flash alone and 5 fewer than hy4 alone, saving CNY 2.56 against hy4.</figcaption></figure>

The cheaper model handled 29.3% of the questions in Figure 5, but the bill fell by only 17.4%. The 88 answers originally cost CNY 2.574, or CNY 0.029 each on average. That was already well below the CNY 0.049 average for the full set. Using `hy4-flash` brought the cost of those 88 answers down to CNY 0.013. The savings depend on which questions switch models.

### 4.2 Fine-tuning methods and prediction targets

The [experiment repository](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab) records 14 runs. The targets included the four label strings (`strings`), the number of mistakes (`count`), and whether the model missed at least one or at least two attempts (`binary`). The table includes the manual's recipe, a full fine-tune and the run with the highest validation AUC. Each router used its own validation threshold. Savings are relative to using `hy4` throughout[^12].

| Policy | Accuracy | Test AUC | Cost (CNY) | Savings |
| :--- | ---: | ---: | ---: | ---: |
| Always hy4-flash | 60.7% | — | 0.04 | 99.7% |
| Always hy4 | 72.3% | — | 14.76 | — |
| **s-lora16** | **70.7%** | **0.711** | **12.20** | **17.4%** |
| base-1 | 72.0% | 0.699 | 11.80 | 20.1% |
| b1-l64-lr5e5-e5 | 70.7% | 0.705 | 11.67 | 20.9% |
| Oracle (known first answer) | 81.0% | — | 8.47 | 42.6% |
| Ceiling (known difficulty) | 75.3% | 0.990 | 6.91 | 53.2% |

The full fine-tune `base-1` got 4 more questions right than `s-lora16` for CNY 0.40 less. Of the 14 runs, `b1-l64-lr5e5-e5` had the highest validation AUC at 0.741. It used LoRA rank 64 for 5 epochs to predict whether `hy4-flash` would miss at least one attempt. It matched the test accuracy of `s-lora16` while saving 20.9%. AUC describes the ranking across the whole set. The bill also depends on which individual questions change models near the threshold.

The last two rows use information available only after answering. Oracle knows whether the first attempt by `hy4-flash` will be correct and sends only its mistakes to `hy4`. Ceiling uses the true difficulty labels from 3 attempts as scores and selects a threshold on validation. These offline comparisons show how routing changes when the outcomes are known in advance.

## 5. Where the router made a difference

### 5.1 The questions that changed the score

How many of the 156 questions that both models got right did the router send to `hy4-flash`? We matched the questions in Figure 6 to those in Figure 1 and found 61. Switching models on that group saved CNY 0.97. We saved a further CNY 0.63 on 10 questions both models missed. These 71 decisions affected only the bill.

The other 17 changed the score. Switching to `hy4-flash` turned 11 correct answers into mistakes and fixed 6 mistakes. The net loss of 5 out of 300 lowered accuracy by about 1.7 percentage points. The one-point limit applied to the validation set. It did not guarantee the same margin on new questions.

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>Figure 6. Each cell is one question. Scores increase from left to right, row by row. Select Last 7 to see the questions closest to the threshold.</figcaption></figure>

In the first 81, six losses and six gains canceled out. The final seven scored between 0.186908 and 0.191345, just below the threshold of 0.192046. Only `hy4` got five of them right. The other two had the same outcome under both models.

### 5.2 Two mistakes with different histories

One [Big-Math question](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/candidates.jsonl) scored 0.186908. It asks for the area of triangle AOB given polar coordinates A(2, π/3) and B(5, 5π/6). The angle at the origin is π/2, giving an area of 2 × 5 ÷ 2 = 5. The stronger model got it right. The first answer from `hy4-flash` was 5√3/2, and its other two attempts were also wrong.

An age problem from MATH-500 scored 0.188166. The correct answer was 10 years. The [three recorded attempts](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/answers.jsonl) from `hy4-flash` were 11, 10 and 10. Its only mistake came on the first attempt, the one used for testing. The router learns from the error rate across three attempts, but the policy gets one answer per test question. Both of these mistakes cost one point.

We identified this group of seven after looking at the test answers. Moving the threshold just below them would improve the score on this set, but it would use test outcomes to tune the policy. We kept the threshold at 0.192046 to measure how the validation rule performed on new questions.

### 5.3 Why three runs of the same recipe saved different amounts

Figure 7 compares the published run with the two reruns in the [Chinese manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3). All three routers handled the same 300 questions. Each used its own threshold selected on the validation set[^13].

<figure class="post-figure" data-figure="training-runs" data-widget="router-lab-runs"><figcaption>Figure 7. The blue bars show the share sent to hy4-flash. The green bars show savings relative to using hy4 throughout. Both use the same percentage scale.</figcaption></figure>

The workbench rerun sent 50 questions to `hy4-flash`, down from 88 in the published run. The extra expense bought four more correct answers. The server rerun fell between them at 66 questions.

On 200 validation questions, one additional mistake costs 0.5 percentage points of accuracy. The published run got exactly 170 right at its chosen threshold. A small shift in the ordering of questions after training can rule out a policy that just met the target. Both reruns sent more questions to `hy4`, slightly improving test accuracy and reducing savings.

## 6. Discussion

For a different workload, start by giving both models the same real requests with explicit acceptance criteria. Identify which requests only the stronger model can handle. Separate training, validation and test examples, then choose a threshold for your own error tolerance. If mistakes require expensive human review, inspect the errors introduced by switching models individually.

The reported bill covers only the answering models. The reference router saved CNY 2.56 per 300 questions, about CNY 0.0085 per question. Even if losing 5 correct answers is acceptable, the per-question cost of labeling data, training and running the router must stay below that amount for total costs to fall.

[^1]: [Router Lab v1.3 manual and data](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [Test results by routing policy (main.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^3]: [Recorded answers by question (outcomes_test.jsonl)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^4]: [Pilot comparisons, sources and labels (data/README.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^5]: [Scores by question (s-lora16.jsonl)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^6]: [Difficulty scoring (score.py)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^7]: [Checkpoint selection and evaluation](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [All 219 validation thresholds (s-lora16.val.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^9]: [LlamaFactory workbench guide](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab/manual)
[^10]: [LoRA training configuration (s-lora16.yaml)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^11]: [Routing results on all 300 test questions (s-lora16.test.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.test.json)
[^12]: [Validation AUC by run (sweep.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^13]: [Three runs from the Chinese manual (your-run.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
