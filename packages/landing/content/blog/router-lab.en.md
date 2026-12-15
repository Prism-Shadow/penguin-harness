---
title: "Training a 0.8B model to route questions in PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "We trained a router on 800 questions to choose between hy4-flash and hy4. This article covers the method, desktop and CLI instructions, and a comparison of costs and accuracy on 300 test questions."
---

In Router Lab, we used PenguinHarness 0.2.22 and the [LlamaFactory plugin 0.4.0](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) to fine-tune Qwen3.5-0.8B with LoRA. Given a question, the small model estimates the risk that `hy4-flash` will get it wrong. That estimate determines whether to call the more expensive `hy4`. This article covers how we designed the routing rule, how to reproduce the experiment in the workbench or the CLI, and what we found when we checked the answers and costs for 300 test questions[^1].

## 1. Why we trained a router

When a model can answer a question correctly straight away, generating thousands of reasoning tokens adds cost without improving the score. We wanted to save that expense while keeping the stronger model available for questions that benefit from it. We started by comparing the kinds of questions each model could handle.

We ran a pilot on 150 questions. With thinking enabled on both models, `hy4-flash` reached 88% accuracy and `hy4` reached 81%. Disabling thinking on `hy4-flash` dropped its accuracy to 64%, but it could still answer most questions correctly. We chose that pairing to study which questions could skip the extra reasoning[^2].

On the 300-question test set, we compared the first recorded attempt by each model. Using `hy4-flash` throughout gave us 182 correct answers for CNY 0.04, or 60.7% accuracy. With `hy4` we got 217 right. Accuracy rose to 72.3% and the bill rose to CNY 14.76[^3].

Using unrounded costs, the total bills differed by a factor of about 345. At the [rates recorded for the experiment](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab), a million uncached input tokens cost CNY 0.25 for the first model and CNY 3 for the second. Output cost CNY 1 and CNY 9 respectively. Token prices explain only part of the difference. Including reasoning tokens, `hy4` averaged 5,439 output tokens per answer across the source dataset, compared with 83 for `hy4-flash`.

Matching the answers by question revealed where the higher bill paid off. On 156 questions both models were right, so we could have used the cheaper one without losing a single correct answer. Only `hy4` was right on 61 questions, only `hy4-flash` was right on 26, and both missed the remaining 57. The difference between those 61 and 26 questions accounts for the stronger model's net gain of 35[^4].

A service has to choose before either answer exists. We wanted to identify the questions that `hy4-flash` could handle before paying to generate a long solution. We used past attempts to train a 0.8B model to predict when `hy4-flash` would struggle. This small model, the router, scores each incoming question. Only one of the two answering models receives it.

## 2. Experimental design and evaluation

### Data and difficulty labels

We took 1,500 questions from SuperGPQA, MMLU-Pro, MATH-500, AIME 2025, Big-Math and WebInstruct. We selected questions that we could grade by matching a choice, number or short answer against a reference. For each question we collected 3 independent attempts from `hy4-flash` and 1 from `hy4`. We labeled difficulty with the fraction of `hy4-flash` attempts that were wrong. Getting just 1 of 3 right gives a label of 0.67.

We first drew a stratified test set of 300 questions by source and the two models' outcomes. Of the remaining questions, 200 defeated `hy4` and all 3 attempts by `hy4-flash`. Switching models could not improve those outcomes, so we left them out of training and validation. We kept such questions in the test set to measure performance on requests that neither model could handle.

| Split | Questions | Purpose |
| :--- | ---: | :--- |
| Training | 800 | Fine-tune Qwen3.5-0.8B on questions and difficulty labels |
| Validation | 200 | Choose the checkpoint and routing threshold |
| Test | 300 | Compare accuracy and cost after fixing both choices |
| Unused | 200 | All 4 attempts failed and the question was outside the test set |

### Turning four labels into a continuous score

LoRA freezes the original weights and trains a small set of additional parameters. We trained the model to predict one of four labels, `0.00`, `0.33`, `0.67` and `1.00`. Taking the single most likely label would leave almost every question tied. In the reference predictions, `0.00` was the most likely label for 299 of the 300 test questions[^5].

The scoring script uses teacher forcing to calculate the probability of each complete label sequence. It normalizes those probabilities across the four candidates and uses them to compute a weighted average of the labels. This expected value preserves differences between questions even when they share the same most likely label[^6].

Consider two examples from MATH-500. For the instruction to simplify 3/√27, the router assigned 88.1% probability to `0.00`, giving a weighted score of 0.074. For a problem asking for a hyperbola's parameters given its foci and a distance difference, the probability of `0.00` fell to 57.6% and the score rose to 0.319. Both models simplified the radical correctly. Only `hy4` solved the hyperbola problem.

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-en-title"><title id="router-lab-two-routes-en-title">Two questions routed at the same threshold</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">Simplify 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">Score 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">Find hyperbola parameters</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">Score 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>Simplify 3/√27</li><li>Score 0.074</li><li>hy4-flash</li><li>Find hyperbola parameters</li><li>Score 0.319</li><li>hy4</li></ol><figcaption>The same router scores both questions. Higher scores favor hy4.</figcaption></figure>

### Selecting the checkpoint and threshold

Training saves a checkpoint every 25 steps. The evaluation script scores the 200 validation questions at each checkpoint and measures how well the scores separate first-attempt mistakes by `hy4-flash` from correct answers. In a pair containing one of each, the missed question should rank higher. The script keeps the checkpoint with the highest validation AUC, using validation loss to break ties. Step 125 of the 150-step reference run won with a validation AUC of 0.688[^7].

We then needed a score above which we would call `hy4`. Questions at or below that threshold go to `hy4-flash`. On the validation set, `hy4` alone got 172 right for CNY 8.27. We allowed a drop of 1 percentage point in accuracy, equivalent to 2 fewer correct answers out of 200.

Combining all validation scores with values from 0 to 1 in steps of 0.05 gave us 219 distinct thresholds. For each threshold we looked up the selected model's first recorded attempt on each question. We chose the least expensive policy with at least 170 correct answers. At 0.192046 the reference router sent 58 questions to `hy4-flash`. The two answering models got 170 right for CNY 6.43. The next threshold, 0.192716, sent 1 more question to `hy4-flash` and left just 169 correct[^8].

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Choose one of the 5 thresholds above to move the blue dot among the 219 candidates. The dashed blue line marks the target of 170 correct answers.</figcaption></figure>

## 3. Reproducing the experiment in PenguinHarness

A manual run involves registering the datasets in [LlamaFactory](https://github.com/hiyouga/LlamaFactory), writing the training YAML, following terminal logs and passing the output directory to the evaluation script. In PenguinHarness you can describe the data, model and training parameters in a conversation. The agent prepares the datasets and configuration, and the workbench lets you review and edit each setting before training starts[^9].

### Training environment

Use a Linux host with NVIDIA drivers, Docker, NVIDIA Container Toolkit and `uv`. We recommend at least 24 GB of VRAM and about 45 GB of free disk space. The manual uses an RTX 5090 with 32 GB of VRAM. Allow 30 to 60 minutes for the initial downloads. With the model and image cached, training took about 6 minutes and evaluation another 5 to 11 minutes. The agent needs a model API key. Fine-tuning runs on the local or remote GPU.

### Starting a desktop run

Install the [PenguinHarness desktop app](https://penguin.ooo/download/) and configure your API key in the model library. For a remote GPU, add the server over SSH in Machines and select it as the agent's execution host. Attach the [LlamaFactory plugin package](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) in the agent's chat and ask it to install the plugin for this agent. Open LlamaFactory in App Center.

Send the training request below in New training. The reference recipe, `s-lora16`, uses LoRA rank 16, alpha 32, dropout 0.05, learning rate `1e-4`, batch size 2 and 8 gradient accumulation steps for 3 epochs. Check the GPU index and the counts of 800 training and 200 validation questions, then confirm and start training. When it finishes, open a fresh chat with the same agent and send the evaluation request. The script selects a new checkpoint and threshold for this run and reports its results alongside the published run[^10].

<figure class="post-figure" data-figure="reproduce" data-widget="router-lab-reproduce"><ol class="fig-steps"><li>Use the desktop workbench for a full run or the CLI for a 50-question check. The scripts replay results on CPU or retrain on GPU.</li></ol><figcaption>The workbench and CLI use an agent. The CPU script replays saved predictions, and the GPU script trains and evaluates the model independently.</figcaption></figure>

### Reading the curves and tuning the learning rate

Open the task link to follow training in real time. In the manual, training loss fell sharply during the first 20 steps and then leveled off while validation loss continued to decline slowly. If validation loss starts climbing as training loss falls, the model may be overfitting. For a failed job, click Let AI look at it. The manual deliberately misspells the template as `qwen3_5x`. The agent found the extra `x` in the logs, restored `qwen3_5` and presented the corrected configuration for approval.

We also selected RSI self-evolution on the task page to try two more learning rates. In the [run documented in Chinese](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/a-retrain-compare.json), the baseline at `1e-4` reached a minimum validation loss of 0.1659. The agent doubled the rate to `2e-4` and got 0.1664, then tried the midpoint of `1.5e-4` and got 0.1670. The trials took about 14 minutes in total. The original learning rate gave the lowest loss. To see whether tuning improved routing, compare accuracy and cost with the same evaluation script.

### A short CLI run on a server

For an SSH session, select CLI test above. Configure the model and start `penguin server`, then install the plugin, create the agent and download the repository in another terminal. Use `penguin chat` to train for 30 steps, validating and saving every 15 steps. In the same conversation, set `TEST_SET=router_test_50` for evaluation on a fixed stratified sample of 50 questions from the 300-question test set.

With downloads cached, the two exchanges took about 5 minutes. The short run got 37 right for 74.0% accuracy and 11.0% savings. On those same 50 questions the fully trained reference model got 36 right for 72.0% accuracy and 22.1% savings. Just one answer separates the two accuracy figures. We use this sample to check the setup and all 300 questions for the comparisons below.

## 4. Results and comparisons

### The 88 questions that switched models

After fixing the checkpoint and threshold, we routed each test question and looked up the selected model's first recorded answer. That kept the answers and charges for each question fixed across router comparisons. To check the numbers without training, choose CPU replay above, run `reproduce_tables.sh` and open `router-lab/results/main.md`[^11].

The reference router sent 212 questions to `hy4` and 88 to `hy4-flash`. Together they got 212 right, reaching 70.7% accuracy for CNY 12.20. Compared with using `hy4` throughout, the router saved CNY 2.56 and lost 5 correct answers.

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-en-title"><title id="router-lab-test-cost-en-title">Correct answers and cost for three policies on 300 test questions</title><text class="fig-title" x="4" y="19" text-anchor="start">Policy</text><text class="fig-title" x="115" y="19" text-anchor="start">Correct / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">Cost (CNY)</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.76</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">LoRA router</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.20</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.04</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>Policy</li><li>Correct / 300</li><li>Cost (CNY)</li><li>hy4</li><li>217   (72.3%)</li><li>14.76</li><li>LoRA router</li><li>212   (70.7%)</li><li>12.20</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.04</li></ol><figcaption>Routing got 30 more right than hy4-flash alone and 5 fewer than hy4 alone, saving CNY 2.56 against hy4.</figcaption></figure>

Of the 88 questions that switched, both models got 61 right and 10 wrong. The remaining 17 account for the entire difference. Switching to `hy4-flash` turned 11 correct answers into errors and corrected 6 errors, a net loss of 5. Dividing 5 by 300 gives a drop of about 1.7 percentage points. The 1-point limit applied when choosing the threshold on validation. It could still be exceeded on new questions.

The cheaper model handled 29.3% of the questions, but those questions accounted for only about 17.4% of the original bill. At the recorded token usage, these 88 answers cost CNY 2.574 from `hy4` and CNY 0.013 from `hy4-flash`. Dividing the difference in total cost by the all-`hy4` bill gives savings of 17.4%.

### Fine-tuning methods and prediction targets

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

## 5. Retraining and operating costs

Two more runs of `s-lora16` on the same data produced different savings. The table compares the published run with the server script and desktop workbench runs recorded in the [Chinese manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)[^13].

| Run | Validation AUC | Questions to hy4 | Test accuracy | Savings |
| :--- | ---: | ---: | ---: | ---: |
| Published | 0.688 | 212 | 70.7% | 17.4% |
| Server script | 0.679 | 234 | 71.7% | 10.5% |
| Workbench | 0.676 | 250 | 72.0% | 6.9% |

On 200 validation questions, one additional mistake costs 0.5 percentage points of accuracy. The published run got exactly 170 right at its chosen threshold. A small shift in the ordering of questions after training can rule out a policy that just met the target. Both reruns sent more questions to `hy4`, slightly improving test accuracy and reducing savings.

For a different workload, start by giving both models the same real requests with explicit acceptance criteria. Identify which requests only the stronger model can handle. Separate training, validation and test examples, then choose a threshold for your own error tolerance. If mistakes require expensive human review, inspect the errors introduced by switching models individually.

The reported bill covers only the answering models. The reference router saved CNY 2.56 per 300 questions, about CNY 0.0085 per question. Even if losing 5 correct answers is acceptable, the per-question cost of labeling data, training and running the router must stay below that amount for total costs to fall.

[^1]: [Router Lab v1.3 manual and data](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [Question sources and difficulty labels (data/README.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^3]: [Test results by routing policy (main.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^4]: [Recorded answers by question (outcomes_test.jsonl)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^5]: [Scores by question (s-lora16.jsonl)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^6]: [Difficulty scoring (score.py)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^7]: [Checkpoint selection and evaluation (04_evaluate.sh)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [All 219 validation thresholds (s-lora16.val.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^9]: [Workbench and CLI guide (manual/README.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/README.md)
[^10]: [LoRA training configuration (s-lora16.yaml)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^11]: [Rebuild the tables on CPU (reproduce_tables.sh)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/reproduce_tables.sh)
[^12]: [Validation AUC by run (sweep.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^13]: [Three runs from the Chinese manual (your-run.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
