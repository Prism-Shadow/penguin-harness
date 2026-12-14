---
title: "Training a 0.8B model to route questions in PenguinHarness"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "In Router Lab, we fine-tuned Qwen3.5-0.8B on 800 questions. What did we give up to save 17.4% on 300 test questions?"
---

In Router Lab, both `hy4-flash` and `hy4` simplified 3/√27 correctly. Only `hy4` found a hyperbola's parameters given its foci and a distance difference.

**A router has to choose a model before it sees either answer**. We fine-tuned Qwen3.5-0.8B with LlamaFactory in PenguinHarness to predict where `hy4-flash` would struggle. We then replayed recorded answers to 300 test questions to measure the trade-off[^1].

**TL;DR**

- The router sent 88 of 300 questions to `hy4-flash` and 212 to `hy4`.
- Compared with using `hy4` throughout, answer costs fell 17.4%, from CNY 14.76 to CNY 12.20.
- Correct answers fell from 217 to 212, a drop of 1.7 percentage points.

## Measuring difficulty by counting mistakes

Difficulty depends on the model. We disabled thinking for `hy4-flash` and kept the default for `hy4`. For each automatically gradable training question from MATH-500, MMLU-Pro and other datasets, `hy4-flash` answered independently 3 times[^2].

**Difficulty is the fraction of 3 attempts that fail**. Getting 1 right gives 0.67. The 800 training questions have four possible labels, 0.00, 0.33, 0.67 and 1.00.

We score each new question by averaging the four labels weighted by their predicted probabilities. Even when 0.00 is most likely, the other probabilities can separate two scores[^3].

The radical scored 0.074 and the hyperbola 0.319. A threshold between them sends the questions to different models[^4].

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-en-title"><title id="router-lab-two-routes-en-title">Two questions routed at the same threshold</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">Simplify 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">0.074 ≤ 0.192046</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">Find hyperbola parameters</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">0.319 &gt; 0.192046</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>Simplify 3/√27</li><li>0.074 ≤ 0.192046</li><li>hy4-flash</li><li>Find hyperbola parameters</li><li>0.319 &gt; 0.192046</li><li>hy4</li></ol><figcaption>At 0.192046, hy4-flash gets the radical and hy4 gets the hyperbola.</figcaption></figure>

## Fine-tuning Qwen3.5-0.8B in the workbench

In PenguinHarness 0.2.22, install the [LlamaFactory plugin 0.4.0](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) on an agent. Choose a Linux host with an NVIDIA GPU and open LlamaFactory in "App Center"[^5].

> Use the s-lora16 recipe from [Router Lab v1.3](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab) to fine-tune with LoRA for 3 epochs. Validate and save every 25 steps. Show the configuration first.

Before confirming, check for 800 training questions, 200 validation questions, rank 16 and learning rate `1e-4`[^6].

The manual deliberately misspells the template as `qwen3_5x`. After the failure, click "Let AI look at it". The agent spots the extra `x` in the logs, restores `qwen3_5` and asks before restarting.

Watch the live loss curves. Rising validation loss alongside falling training loss suggests overfitting.

Click "RSI self-evolution", then "Start". The agent reads the curves and varies only the learning rate across two trials.

In the [Chinese manual's run](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/a-retrain-compare.json), minimum validation loss was 0.1659 at `1e-4`. Doubling to `2e-4` yielded 0.1664, then trying the midpoint `1.5e-4` yielded 0.1670. **Neither trial lowered validation loss.**

## How we chose 0.192046

Validation AUC measures how well the model ranks likely mistakes ahead of correct answers. Ask the agent to run `04_evaluate.sh`, which keeps only the checkpoint with the highest validation AUC[^7].

In the published 150-step run, step 125 won with a validation AUC of 0.688[^8].

The router sends questions scoring above the threshold to `hy4` and the rest to `hy4-flash`.

On 200 validation questions, `hy4` alone got 172 right for CNY 8.27. We allowed a drop of 1 percentage point, or 2 fewer correct answers. **We picked the cheapest threshold that kept at least 170 answers correct**[^9].

Combining validation scores with steps of 0.05 from 0 to 1 gave 219 thresholds. At 0.192046 we got 170 right for CNY 6.43. The next threshold, 0.192716, gave us 169. At 0.20 we spent CNY 6.08 and missed by 4.

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>At 0.192046, the cheapest qualifying option gets 170 right for CNY 6.43.</li></ol><figcaption>Choose one of the 5 thresholds above to move the blue dot among the 219 candidates. The dashed blue line marks the target of 170 correct answers.</figcaption></figure>

## The 88 questions that switched models

We fixed the checkpoint and threshold, then replayed each chosen model's first recorded answer and cost across 300 test questions. The bill excludes training and running the router[^10].

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-en-title"><title id="router-lab-test-cost-en-title">Correct answers and cost for three policies on 300 test questions</title><text class="fig-title" x="4" y="19" text-anchor="start">Policy</text><text class="fig-title" x="115" y="19" text-anchor="start">Correct / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">Cost (CNY)</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.76</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">Router Lab</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.20</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.04</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>Policy</li><li>Correct / 300</li><li>Cost (CNY)</li><li>hy4</li><li>217   (72.3%)</li><li>14.76</li><li>Router Lab</li><li>212   (70.7%)</li><li>12.20</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.04</li></ol><figcaption>Routing got 30 more right than hy4-flash alone and 5 fewer than hy4 alone, saving CNY 2.56 against hy4.</figcaption></figure>

The 1 percentage point limit applied only on validation. The test gap reached 1.7 points. With 212 questions staying on `hy4`, only the other 88 could affect the outcome.

Both models got 61 right and 10 wrong. **The remaining 17 questions account for the entire accuracy gap**.

On 11, only `hy4` was right. On 6, only `hy4-flash` was right. That left the router 5 correct answers behind[^11].

Those 88 questions accounted for 29.3% of the test set. Their token bill fell from CNY 2.574 to CNY 0.013, saving CNY 2.56 or 17.4% of the total.

## Replaying the results and retraining

Retraining by server script and in the workbench sent 234 and 250 questions to `hy4`. Accuracy reached 71.7% and 72.0%, while savings fell to 10.5% and 6.9%[^12].

Small variations in training can change the ranking of the 200 validation questions. One extra mistake can rule out a threshold that got exactly 170 right. That can send more questions to `hy4`.

**Check which questions switched models before comparing totals.**

Install `uv` and get the code for the [lab manual](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3). To check the numbers, run `reproduce_tables.sh` on CPU[^13].

To retrain, use `reproduce_train.sh` on GPU for the full 300 questions. For a quick check, ask the agent in `penguin chat` to train for 30 steps and evaluate 50 questions.

<figure class="post-figure" data-figure="reproduce" data-widget="router-lab-reproduce"><ol class="fig-steps"><li>Replay on CPU, retrain on GPU and evaluate 300 questions, or try 30 steps and 50 questions in the CLI.</li></ol><figcaption>With the model and image cached, the CLI run in the manual took about 5 minutes. Each of the 50 questions is worth 2 percentage points. Use this run to check the setup and all 300 questions to measure savings.</figcaption></figure>

[^1]: [Router Lab v1.3 manual and data](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [Question sources and difficulty labels (data/README.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^3]: [Difficulty scoring (score.py)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^4]: [Scores by question (s-lora16.jsonl)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^5]: [Workbench and CLI guide (manual/README.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/README.md)
[^6]: [LoRA training configuration (s-lora16.yaml)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^7]: [Checkpoint selection and evaluation (04_evaluate.sh)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [Validation AUC by run (sweep.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^9]: [All 219 validation thresholds (s-lora16.val.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^10]: [Test results by routing policy (main.md)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^11]: [Recorded answers by question (outcomes_test.jsonl)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^12]: [Three runs from the Chinese manual (your-run.json)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
[^13]: [Rebuild the tables on CPU (reproduce_tables.sh)](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/reproduce_tables.sh)
