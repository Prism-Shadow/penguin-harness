---
title: "用 PenguinHarness 训练一个会选模型的小模型"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "Router Lab 用 800 道题微调 Qwen3.5-0.8B，让它在 hy4-flash 和 hy4 之间逐题选择。300 道测试题省下 17.4% 的答题费，代价是什么？"
---

在 Router Lab 里，`hy4-flash` 和 `hy4` 都能化简 3/√27。换成根据焦点和距离差求双曲线参数，只有 `hy4` 答对了。

**选模型时，路由器只能看到题目**。我们用 PenguinHarness 和 LlamaFactory 微调 Qwen3.5-0.8B。它预测 `hy4-flash` 容易答错哪些题。我们用 300 道测试题的作答记录核算费用和准确率[^1]。

**TL;DR**

- 300 题中，88 道交给 `hy4-flash`，212 道交给 `hy4`。
- 相比全用 `hy4`，答题费从 14.76 元降到 12.20 元，节省 17.4%。
- 答对题数从 217 道降到 212 道，准确率下降 1.7 个百分点。

## 用答错的次数标注难度

难度取决于谁来答。`hy4-flash` 关闭思考，`hy4` 保留默认思考模式。我们从 MATH-500、MMLU-Pro 等题库选出能按规则判分的题，让 `hy4-flash` 对每道训练题独立作答 3 次[^2]。

**难度标签取 3 次作答的错误比例**。只答对 1 次，标签就是 0.67。800 道训练题有四档标签，分别为 0.00、0.33、0.67 和 1.00。

新题的得分是四个标签按预测概率加权的平均值。即便最可能的标签都是 0.00，其余标签的概率也能拉开分数[^3]。

根式题得了 0.074，双曲线题得了 0.319，恰好落在分界线两侧[^4]。

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-zh-title"><title id="router-lab-two-routes-zh-title">两道题在同一阈值下的分流结果</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">化简 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">0.074 ≤ 0.192046</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">求双曲线参数</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">0.319 &gt; 0.192046</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>化简 3/√27</li><li>0.074 ≤ 0.192046</li><li>hy4-flash</li><li>求双曲线参数</li><li>0.319 &gt; 0.192046</li><li>hy4</li></ol><figcaption>阈值为 0.192046 时，根式题交给 hy4-flash，双曲线题交给 hy4。</figcaption></figure>

## 在工作台微调 Qwen3.5-0.8B

在 PenguinHarness 0.2.22 中给 Agent 安装 [LlamaFactory 插件 0.4.0](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0)。选有 NVIDIA 显卡的 Linux 主机，在「应用中心」打开工作台[^5]。

> 用 [Router Lab v1.3](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab) 的 s-lora16 配方做 LoRA 微调，训练 3 轮，每 25 步验证并保存。先列配置。

核对清单里的训练集 800 题、验证集 200 题、秩 16 和学习率 `1e-4`，点「确认并开始训练」[^6]。

手册中有一次故意把模板写成 `qwen3_5x`。失败后点「让 AI 看看」，Agent 从日志找出多写的 `x`，改回 `qwen3_5`，等你确认后重试。

在「曲线」里实时看损失。训练损失下降而验证损失持续回升，可能是过拟合。

点「RSI 自进化」再点「开始」，Agent 会根据曲线自动做两轮实验，只调学习率。

[中文手册的记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/a-retrain-compare.json)里，基线 `1e-4` 的最低验证损失是 0.1659。学习率翻倍到 `2e-4`，损失升至 0.1664。再试中间值 `1.5e-4`，得到 0.1670。**基线表现最好**。

## 为什么把阈值定在 0.192046

验证 AUC 衡量模型把易错题排在前面的能力。请 Agent 运行 `04_evaluate.sh`，脚本只保留验证 AUC 最高的检查点[^7]。

参考训练共 150 步，第 125 步以验证 AUC 0.688 入选[^8]。

得分高于阈值的题交给 `hy4`，其余交给 `hy4-flash`。

200 道验证题全用 `hy4` 能答对 172 道，花 8.27 元。我们允许准确率下降 1 个百分点，即少答对 2 道。**在答对至少 170 道题的方案里，选费用最低的**[^9]。

把验证分数与从 0 到 1 每隔 0.05 取的值合并去重，得到 219 个阈值。取 0.192046 时，正好答对 170 道，花 6.43 元。再往上挪一档到 0.192716，就只答对 169 道。调到 0.20，费用降到 6.08 元，离目标还差 4 道。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>切换上方的 5 个阈值，蓝点会在 219 个候选方案中标出当前选择。蓝色虚线是答对 170 题的达标线。</figcaption></figure>

## 换了模型的 88 道题

固定检查点和阈值后，我们给 300 道测试题逐题选模型，查出该模型首次作答的对错和费用。账单只算答题费，路由模型的训练和推理费另计[^10]。

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-zh-title"><title id="router-lab-test-cost-zh-title">300 道测试题上三种策略的答对题数和答题费用</title><text class="fig-title" x="4" y="19" text-anchor="start">答题策略</text><text class="fig-title" x="115" y="19" text-anchor="start">答对题数 / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">答题费（元）</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.76</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">逐题分流</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.20</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.04</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>答题策略</li><li>答对题数 / 300</li><li>答题费（元）</li><li>hy4</li><li>217   (72.3%)</li><li>14.76</li><li>逐题分流</li><li>212   (70.7%)</li><li>12.20</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.04</li></ol><figcaption>分流比全用 hy4-flash 多答对 30 道，比全用 hy4 少答对 5 道，少花 2.56 元。</figcaption></figure>

1 个百分点的限制只用于选阈值，测试准确率实际降了 1.7 个百分点。212 道题仍由 `hy4` 作答，差异都来自另外 88 道。

其中 61 道两个模型都答对，10 道都答错。**剩下的 17 道题，才决定了准确率的差距**。11 道只有 `hy4` 答对，6 道只有 `hy4-flash` 答对，合计少答对 5 道[^11]。

这 88 道题占测试集的 29.3%。按 token 计费，它们原本只花了 2.574 元，换模型后花了 0.013 元。省下的 2.56 元占原账单的 17.4%。

## 复算账单和重新训练

同一配方再跑两次，服务器脚本和工作台分别把 234 道和 250 道题交给 `hy4`。准确率升至 71.7% 和 72.0%，节省率降至 10.5% 和 6.9%[^12]。

微调时的随机波动可能改变 200 道验证题的难度排序。多错一道，原本刚好答对 170 道的方案就会出局，路由器可能得把更多题交给 `hy4`。**复现时，先看哪些题换了模型，再看总费用**。

先装好 `uv`，按 [实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3) 下载代码。只想核对数字，用 `reproduce_tables.sh` 在 CPU 上复算即可[^13]。

在 GPU 上运行 `reproduce_train.sh`，可重新微调并评估全部 300 道题。只想跑通流程，可以用 `penguin chat` 让 Agent 训练 30 步、评估 50 道题。

<figure class="post-figure" data-figure="reproduce" data-widget="router-lab-reproduce"><ol class="fig-steps"><li>用 CPU 复算账单，用 GPU 重训并评估 300 道题，或用 CLI 训练 30 步、评估 50 道题。</li></ol><figcaption>模型和镜像已缓存时，手册里的 CLI 快测约用 5 分钟。50 道题里，每道题占 2 个百分点。快测能确认流程跑通，估算节省率仍要看完整的 300 题。</figcaption></figure>

[^1]: [Router Lab v1.3 实验手册与数据](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [题库来源与难度标注（data/README.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^3]: [难度打分脚本（score.py）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^4]: [逐题难度预测（s-lora16.jsonl）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^5]: [工作台与命令行操作指南（manual/README.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/README.md)
[^6]: [LoRA 训练配置（s-lora16.yaml）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^7]: [检查点筛选与评估脚本（04_evaluate.sh）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [各次训练的验证 AUC（sweep.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^9]: [219 个候选阈值的验证结果（s-lora16.val.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^10]: [测试集策略对比（main.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^11]: [两个模型的逐题作答记录（outcomes_test.jsonl）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^12]: [三次训练的分流对比（your-run.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
[^13]: [用 CPU 复算结果（reproduce_tables.sh）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/reproduce_tables.sh)
