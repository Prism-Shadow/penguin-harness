---
title: "用 PenguinHarness 开展模型微调的 AutoResearch 实验"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "让 Agent 用 LoRA 微调 Qwen3.5-0.8B，按题选择 hy4 或 hy4-flash。从六个公开题库到两轮自主调整，看看 Agent 如何选择训练方案，以及换一批题后能省多少钱。"
---

本文介绍如何使用 PenguinHarness 0.2.22 开展一次模型微调实验。我们用自然语言说明微调需求和验收标准。Agent 负责准备数据、设计并执行微调方案，在测试集上评估效果并分析结果。

我们指定用 LoRA 微调 Qwen3.5-0.8B，让它根据题目难度选择答题模型。简单题交给费用较低的 hy4-flash（下文简称 Flash），复杂题交给 hy4。按[实验配置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answer.json)，Flash 关闭思考，直接作答。hy4 沿用默认设置，[官方文档](https://github.com/Tencent-Hunyuan/Hy4/blob/main/README_CN.md#快速开始)注明默认思考强度为高（`high`）。

我们使用 DeepSeek-V4.1-Flash-1017 作为 Agent 的基座模型。**我们先明确能接受的准确率降幅，再让 Agent 尽量降低答题费用。** 下面的提示词以 2 个百分点为例。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="微调需求">
请用 LoRA 微调 Qwen3.5-0.8B，让它只看题面就能决定由 hy4-flash（关闭思考）还是 hy4（默认思考强度）作答。与全部使用 hy4 相比，测试集准确率最多下降 2 个百分点。在此范围内，尽量降低答题费用。
请从 Hugging Face 选择开源数据集，处理数据并设计微调方案。把数据集划分、标注样例和训练配置发给我，等我确认后再启动微调。
只用验证集选择模型和分流阈值。最后在独立测试集上比较全用 hy4、全用 hy4-flash 和分流三种方案的准确率与费用，在实验报告中说明是否达标。
</figure>

## 1. 数据集构建

### 1.1 数据集选择

Agent 使用了来自 Hugging Face 的六个[公开数据集](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md#sources)，包括 SuperGPQA、WebInstruct、Big-Math、MMLU-Pro、MATH-500 和 AIME 2025，共计 1,500 道题。

这些数据集涵盖数学、自然科学、社会科学和人文等多个领域。所选题目均有标准答案，Agent 可以通过程序自动判断模型的回答是否正确。

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>图 1　数据集来源及题目数量分布。选择扇区或数据集名称，查看两个模型在该题库的首次作答准确率。</figcaption></figure>

### 1.2 数据标注

原始数据集提供了题目和标准答案，缺少路由模型所需的难度标签。

Agent 使用 hy4-flash 在每道题上的实际出错频率来衡量题目难度。每道题包含 hy4-flash 的 3 次独立作答记录和 hy4 的 1 次作答记录，共计 6,000 条。

根据 hy4-flash 三次作答的错误率，全部 1,500 道题的难度标签分为以下四档。

| hy4-flash 答错次数 | 难度标签 | 题目数量 |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

以 MATH-500 中的一道数学题为例。

> 定义运算 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1 的值。

该题的标准答案为 47。hy4-flash 三次作答的结果分别为 47、37、37，答错两次，因此该题的难度标签为 0.67。

### 1.3 数据集划分

Agent 先按题目来源、hy4-flash 答对的次数以及 hy4 是否答对进行分组，从各组中按比例抽取约 20% 的题目，共 300 道，作为独立测试集。

余下的 1,200 道题中，有 200 道题两个模型的四次作答全错。由于切换模型也无法答对这些题，Agent 将它们排除在训练集和验证集之外。测试集保留了这类题目。

剩余 1,000 道题按 8∶2 划分为训练集和验证集。

| 数据集 | 题目数量 | 用途 |
| :--- | ---: | :--- |
| 训练集 | 800 | 微调路由模型 |
| 验证集 | 200 | 选择模型检查点和分流阈值 |
| 测试集 | 300 | 评估分流后的准确率和答题费用 |

<div class="callout callout-info">
<div class="callout-title">核对数据集</div>
<p>先看题型和占比是否符合实际需求，再抽查几道题。对照标准答案，检查 Flash 三次作答的判分是否正确，难度标签是否与答错次数一致。</p>
</div>

## 2. 微调方案设计

### 2.1 微调目标

按照我们的要求，Agent 使用 LoRA 微调 Qwen3.5-0.8B，让模型根据题面预测 hy4-flash 的出错频率。

Agent 将题目内容作为输入，对应的难度标签作为目标输出。训练样本示例如下（译自英文）。

| 字段 | 内容 |
| :--- | :--- |
| 指令 | 预测轻量模型回答该问题的出错概率，输出一个介于 0 和 1 之间的数值。 |
| 输入 | 定义运算 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1 的值。 |
| 目标输出 | 0.67 |

### 2.2 难度打分与模型分流

对于一道新题，路由模型会分别计算四个难度标签（0.00、0.33、0.67、1.00）的预测概率。用这些概率对标签值做[加权平均](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py)，就得到一个介于 0 和 1 之间的连续难度分。难度分越高，表示 hy4-flash 越容易答错这道题。

为了决定哪些题可以交给 hy4-flash，需要为它设定一个难度分上限。这个上限称为**分流阈值**，具体数值要等微调结束、选好模型检查点后再确定。

- 难度分低于或等于阈值，由 hy4-flash 作答。
- 难度分高于阈值，由 hy4 作答。

阈值越高，分给 hy4-flash 的题目越多，答题费用通常会降低，准确率也可能随之下降。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 2　路由模型只读题面，给每道题打分。同一批题共用一个分流阈值。</figcaption></figure>

### 2.3 模型检查点与分流阈值的选择

微调过程中，训练程序定期保存模型检查点（Checkpoint）。

微调完成后，Agent 用各个检查点分别给 200 道验证题打分，保留验证集 AUC 最高的检查点。AUC 衡量模型对题目难度的排序能力。随机取一道 hy4-flash 首次答错的题和一道首次答对的题，路由模型给前者更高难度分的概率越大，AUC 就越高。

**选定检查点后，Agent 才在验证集上确定分流阈值。** 公开实验沿用[评估程序的默认设置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/tables.py#L31)，要求验证集准确率比全用 hy4 最多低 1 个百分点。Agent 在满足要求的阈值中选出答题费用最低的一个。

这里的 1 个百分点用于筛选阈值。开头示例中的 2 个百分点用于验收最终结果，只有在独立测试集上才能判断是否达标。

### 2.4 离线评估

数据标注阶段已经保存了两个模型对每道题的作答结果、判分结果和费用。每次调整阈值，评估程序只需按题号读取所选模型的作答记录，累加答对题数和费用，无需再次调用两个答题模型。

标注时让 hy4-flash 独立作答三次，用来估计它的出错频率。实际分流时，每道题只交给一个模型作答一次，因此评估时统一使用所选模型的**首次作答记录**。

## 3. 模型微调与实验结果

### 3.1 微调参数配置

Agent 通过 PenguinHarness 的 LlamaFactory 插件执行微调。下文以实验仓库公开的 [s-lora16 配置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml)为例，介绍训练和评估过程。

微调时冻结 Qwen3.5-0.8B 的原始权重，只更新 LoRA 参数。主要配置如下。

| 参数 | 取值 |
| :--- | :--- |
| 基座模型 | Qwen3.5-0.8B |
| 微调方式 | LoRA |
| LoRA Rank | 16 |
| LoRA Alpha | 32 |
| LoRA Dropout | 0.05 |
| 学习率 | 1e-4 |
| 学习率调度策略 | 余弦退火（Cosine） |
| 训练轮数 | 3 |
| 每批样本数 | 2 |
| 梯度累积步数 | 8 |
| 最大序列长度 | 2,048 个 token |

<div class="callout callout-info">
<div class="callout-title">确认训练配置</div>
<p>先核对模型、数据集和微调方式，再检查 Agent 设置的学习率和训练轮数。确认所选 GPU 和预计用时符合预算后，点击「确认并开始训练」。</p>
</div>

<figure class="post-figure" data-figure="training-config">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-zh.webp" width="882" height="1000" style="aspect-ratio:882/1000;width:min(100%,540px)" loading="lazy" alt="Agent 生成的训练配置清单，包括模型、数据集、LoRA 参数、GPU 和预计用时" />
<figcaption>图 3　Agent 生成的训练配置清单。图 3、图 4 展示用同一配置重新训练的任务 router-lora-1，本章的评估数据来自公开的 s-lora16 实验。</figcaption>
</figure>

### 3.2 模型微调与检查点选择

训练集共 800 道题，每批处理 2 道题，累积 8 批后更新一次参数，相当于每次使用 16 道题。每轮训练更新 50 次，3 轮共 150 步。训练程序每 25 步验证一次并保存检查点，共保存 6 个检查点。

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />
<figcaption>图 4　工作台中的训练损失和验证损失曲线。验证损失在第 75 步短暂回升，随后继续下降。</figcaption>
</figure>

在 s-lora16 的 [6 个检查点](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json)中，第 125 步的验证集 AUC 最高。继续训练到第 150 步，验证损失略有下降，AUC 却有所降低。因此，Agent 保留了**第 125 步的检查点**。

### 3.3 在验证集上确定分流阈值

选定第 125 步的检查点后，Agent 在 200 道验证题上确定分流阈值。这是测试集评估前的最后一步。

以验证集中的一道排列组合题为例。

> 8 个人围坐在一张圆桌旁，其中指定的 3 个人必须坐在一起。若旋转后相同的座次视为同一种排列，共有多少种不同的排列方式？

路由模型预测这道题的难度分约为 **0.1823**。将阈值从 0.15 提高到 0.20，答题模型就会从 hy4 换成 hy4-flash。两者首次作答都给出了正确答案 720，费用分别约为 0.013 元和 0.00013 元。

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>图 5　圆桌排座题的四个标签概率与难度分。切换阈值，查看同一道题由谁回答、花费多少。</figcaption></figure>

在全部 200 道验证题上，如果每道题都交给 hy4，可以答对 172 道，准确率为 86.0%，费用为 8.27 元。按第 2.3 节的标准，分流后准确率至少要达到 85.0%，即**至少答对 170 道题**。

[评估程序](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/evaluate.py)根据验证题的难度分和一组间隔为 0.05 的固定取值，共比较了 219 个候选阈值。

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>图 6　切换阈值，蓝点会标出对应的答题费和答对题数。虚线表示答对 170 道。</figcaption></figure>

阈值为 0.192046 时，hy4-flash 回答 58 道题，hy4 回答 142 道题，合计答对 170 道，花费 6.43 元。将阈值提高到 0.20，虽然还能节省 0.35 元，但只能答对 166 道题。

在所有满足准确率要求的方案中，**阈值 0.192046 对应的答题费用最低**。

### 3.4 测试集评估结果

Agent 将模型固定在第 125 步，分流阈值固定为 0.192046，在 300 道独立测试题上比较以下三种方案。

| 方案 | 答对 | 准确率 | 费用/元 | 节省率 |
| :--- | ---: | ---: | ---: | ---: |
| 全用 Flash | 182 | 60.7% | 0.04 | 99.7% |
| 全用 hy4 | 217 | 72.3% | 14.76 | — |
| **分流** | **212** | **70.7%** | **12.20** | **17.4%** |

费用节省率以全部使用 hy4 为基准，只统计答题模型的调用费用。数据标注、模型微调和路由模型自身的推理开销另计。

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>图 7　三种答题方案在同一批 300 道测试题上的准确率与费用。</figcaption></figure>

路由模型将 88 道题分配给 hy4-flash，其余 212 道题分配给 hy4。

| 答题模型 | 分配题数 | 答对题数 | 准确率 |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| 合计 | 300 | 212 | 70.7% |

hy4-flash 在全部测试题上的准确率为 60.7%，在路由模型分给它的 88 道题上达到了 76.1%。这说明路由模型筛选出了一批 hy4-flash 更擅长回答的题目。

<div class="callout callout-info">
<div class="callout-title">验收实验结果</div>
<p>全用 hy4 答对了 217 道题。按开头示例，300 道题最多可以少答对 6 道。分流后少答对 5 道，准确率下降约 1.7 个百分点，答题费用节省 17.4%，符合要求。如果只允许下降 1 个百分点，最多就只能少答对 3 道，这个方案便不达标。</p>
</div>

省下的 2.56 元中，约六成来自 WebInstruct。这个题库有 26 道题改用 hy4-flash，节省 1.55 元。Big-Math 改用 hy4-flash 的题更多，共 36 道，却只省了 0.36 元。每道题的调用费用不同，分流题数相近的两个题库，节省的金额也可能相差很大。

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 8　按题库统计改用 Flash 的题数、节省的答题费，以及相对全用 hy4 多答对或少答对的题数。</figcaption></figure>

### 3.5 不同微调配置的对比

`s-lora16` 是实验仓库公布的 [14 组微调配置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md)之一。其中 9 组使用 LoRA，5 组微调全部参数。每组都在验证集上选好检查点和阈值，再用同一批 300 道测试题评估。

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>图 9　蓝线连接帕累托前沿上的 5 组配置。对每个灰点，都能找到一个花费更少、答对题数更多的蓝点。悬停查看费用和答对题数，点选查看配置。</figcaption></figure>

如果 300 道题的答题预算是 12 元，图 9 中的 `base-1` 答对的题最多，花 11.80 元答对 216 道。要再多答对 1 道，最低费用升至 14.16 元，对应的配置是 `b1-lora16`。

即使只改训练轮数，分流结果也会变化。以 LoRA 秩为 64、学习率为 5e-5 的两组配置为例，两者都预测 Flash 在三次作答中是否至少答错一次。训练从 3 轮增加到 5 轮，验证 AUC 从 0.736 升至 0.741。后者在测试集上多分了 35 道题给 Flash，费用节省率从 10.2% 提高到 20.9%，但少答对了 3 道题。

## 4. 案例分析

### 4.1 Agent 如何根据验证结果调整微调方案

在另一次[自主微调实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2)中，我们让 Agent 根据验证结果改进路由模型。第一轮使用 LoRA，秩为 64，学习率为 5e-5，共训练 5 个周期。模型只需预测 Flash 在三次作答中是否至少答错一次。

Agent 从损失曲线中发现了过拟合的迹象。训练损失降至 0.0006，验证损失却升至 0.487。

第二轮，Agent 把学习率减半。验证 AUC 从 0.720 升至 0.730，但答对题数没变，答题费反而增加了。

第三轮，Agent 将预测目标改为第 1.2 节的四档难度标签。这样，Flash 只答错一次和三次全错的题就有了不同的训练标签。

| 轮次 | 主要调整 | 验证 AUC | 验证集答对 | 验证集节省率 |
| :--- | :--- | ---: | ---: | ---: |
| 第一轮 | 初始配置 | 0.720 | 170/200 | 24.9% |
| 第二轮 | 学习率降至 2.5e-5 | 0.730 | 170/200 | 22.1% |
| 第三轮 | 改用四档难度标签 | 0.726 | 170/200 | **28.7%** |

**Agent 最终保留了第三轮的模型。** 验证 AUC 用来选择每轮训练中的检查点。比较不同轮次时，Agent 按当时的规则先看验证集准确率，准确率相同再看费用。三轮都答对了 170 道题，第三轮花费最低。

Agent 只对选中的模型做了一次测试，随后完成部署。这个版本在 300 道测试题上的准确率为 69.3%，比全用 hy4 低 3 个百分点，答题费节省了 24.4%。

### 4.2 两个模型的得分差异

同样是 300 道测试题，hy4 答对 217 道，Flash 答对 182 道。两者相差 35 道。逐题对照后可以看到，**61 道题只有 hy4 得分，另有 26 道题只有 Flash 得分**。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 10　行表示 Flash 的首次作答结果，列表示 hy4 的首次作答结果。选择任意一格，比较两个模型回答这组题的费用。</figcaption></figure>

图 10 的左上角有 156 道题两个模型都答对了，hy4 花了 3.48 元，Flash 只花了 0.03 元。右下角的 57 道题两个模型都没得分，hy4 花了 5.59 元，Flash 花了不到 0.01 元。这两组共 **213 道题（71%）**，换用 Flash 都不影响得分。

再看右上角的 26 道题。查阅[作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)后，我们发现，hy4 没得分的原因并不相同。

- **输出被截断。** 有 12 道题的 hy4 输出达到了 16,384 个 token 的上限。例如，一道井字棋题问先手占据中心后获胜的概率。Flash 用 49 个 token 给出了题库接受的答案 0，hy4 用完了输出额度，仍未给出最终答案。
- **答案格式不符。** 一道历史题问美国宪法第十五修正案是否属于妇女参政运动。标准答案是 `No`。Flash 只回答了 `No`，hy4 也以 `No` 开头，随后补充了解释。按这道题的短答案匹配规则，只有 Flash 得分。

如果事先知道 Flash 会答对哪些题，就可以把它答对的 182 道题交给它，其余 118 道交给 hy4。这样还能答对其中的 61 道，合计 **243 道（81.0%）**，花费 8.47 元，节省 42.6%。这是[实验仓库中的理想对照（Oracle）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md)。实际分流时，路由器只能看到题面。

### 4.3 不同准确率要求下的分流结果

如果业务更看重准确率，可以提高验证集最低答对题数，让 Agent 重新选阈值，无需重新微调。以第 3 章的 `s-lora16` 为例，全用 hy4 能答对 172 道验证题。允许准确率下降 1 个百分点，至少要答对 170 道。放宽到 3 个百分点，最低要求就变成 166 道。

图 11 列出了五种要求下的结果。每一行都先在验证集上选出满足要求且费用最低的阈值，再用这个阈值评估 300 道测试题。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>图 11　点击表格中的一行，查看对应的分流结果。上方滑块调整验证集最低答对题数，下方滑块可逐一查看 219 个候选阈值。</figcaption></figure>

**优先保证准确率。** 验证集上最多能答对 173 道题，对应的最低费用阈值为 0.184456。用它分流，测试集上有 80 道题交给 Flash，两模型合计答对 217 道，与全用 hy4 持平，费用节省 14.8%。

**优先降低费用。** 阈值升至 0.515833 时，全部题目都交给 Flash。图中最左侧的点接近零，200 道验证题实际花了 0.0267 元。300 道测试题花了 0.0428 元，答对 182 道。Flash 每百万输出 token 收费 1 元，hy4 收费 9 元。在这批测试题上，Flash 平均每题输出约 82 个 token，hy4 计入思考过程后平均输出 5,387 个。

**验证集最多下降 1 个百分点。** 按第 3 章的规则，Agent 选出的阈值是 0.192046。测试集上有 88 道题交给 Flash，比优先保证准确率时多了 8 道。费用从 12.57 元降到 12.20 元，答对题数从 217 道降到 212 道。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 12　按难度分从低到高排列交给 Flash 的 88 道题。每格表示相对全用 hy4，这道题的得分是否发生变化。</figcaption></figure>

对照图 10，这 88 道题里有 61 道两个模型都答对，10 道都答错。其余 17 道里，换用 Flash 让 6 道由错变对，11 道由对变错，合计少答对 5 道。

这 5 道题的差距出现在阈值附近。点击图 12 的「前 81 道」，可以看到多答对和少答对的题数恰好抵消。再看「最后 7 道」，其中 5 道只有 hy4 答对，另 2 道换模型不影响得分。

再看图 11。把验证集最低要求从 170 道放宽到 166 道后，测试集答题费从 12.20 元降到 10.91 元，答对题数仍是 212 道。能多省 1.29 元而不损失准确率，是评估完这批测试题后才知道的。

## 5. 总结

本次实验验证了 PenguinHarness 在模型微调任务中的 AutoResearch 能力。Agent 可以自主处理数据、设计并执行微调方案、评估模型并分析结果。**我们需要决定的是，为了节省答题费用，可以接受多大的准确率损失。** 有了这项标准，才能判断 Agent 给出的方案是否适合实际业务。

在第 4.1 节的自主实验中，我们只向 Agent 发送了一条消息。Agent 使用 LoRA 微调 Qwen3.5-0.8B，并根据验证结果先后调整了学习率和训练目标。对比三轮实验的表现后，Agent 选出一个版本，完成了测试和部署。**从提出需求到收到实验报告，整个过程约 26 分钟，无需人工干预。**

## 附录：在 PenguinHarness 中开展 AutoResearch 实验

第 4.1 节的实验使用了 [Router Lab 插件及其内置数据集](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/c021ba236acba050068dee4cb00171d93c5f7258/plugins/router-lab/README.md#how-the-agent-runs-the-loop)。下面用公开发布的 LlamaFactory 插件和同一批题，让 Agent 根据验证结果调整微调方案。仓库已保存两个答题模型的作答记录，评估时无需再次调用它们。

### 第一步：配置 Agent

打开 [PenguinHarness 桌面端](https://penguin.ooo/download)，在「模型库」中填写 API Key，选择 Agent 使用的模型。我们用的是 DeepSeek V4.1 Flash。

在「智能体 → 手动创建」中，将运行位置设为配有 NVIDIA 显卡的 Linux 主机。如果显卡在远程服务器上，先到「机器管理」中通过 SSH 添加这台服务器。

下载 [LlamaFactory 插件](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0)的 `.tgz` 文件。在「插件」页切换到同一台主机，选择「导入插件 → 文件」，将插件安装到刚创建的 Agent。

<figure class="post-figure" data-figure="agent-plugin">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-zh.webp" width="896" height="716" style="aspect-ratio:896/716;width:min(100%,448px)" loading="lazy" alt="LlamaFactory 已安装到 my-gpu-server 上的 LlamaFactory Lab 智能体" />
<figcaption>图 13　LlamaFactory 已添加到服务器 my-gpu-server 上的 LlamaFactory Lab。</figcaption>
</figure>

### 第二步：发送微调需求

打开这个 Agent 的新对话，选择一个空文件夹作为工作区，发送下面这段话。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="使用公开数据开展微调实验">
请用 LoRA 微调 Qwen3.5-0.8B，让它根据题面在 hy4-flash（关闭思考）和 hy4（默认思考强度） 之间分流。请使用 https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab 中的数据划分、作答记录和评估程序。
先把数据集划分、标注样例和 s-lora16 训练配置发给我，等我确认后再开始微调。根据损失曲线和验证结果，自行决定是否再做一到两轮实验。每轮只改一项，记录调整的理由和效果。
只用验证集选择模型和分流阈值。与全用 hy4 相比，验证集准确率最多下降 1 个百分点，请选出达标方案中答题费用最低的一个。在 300 道测试题上评估一次。报告各轮验证结果和选择依据，比较全用 hy4、全用 hy4-flash 和分流三种方案的测试准确率与费用，并判断分流后的测试准确率降幅是否在 2 个百分点以内。
</figure>

Agent 提交训练清单后，核对模型、数据集和 GPU，点击「确认并开始训练」。点击对话中的任务链接即可查看训练进度和损失曲线。

### 第三步：查看实验报告

先看每轮改了什么，验证结果有没有改善。以图 14 中单独调整学习率的实验为例，Agent 尝试了两个新的学习率，验证损失都高于初始值，最终保留了原来的 1e-4。

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台记录两次学习率调整的依据，初始学习率 1e-4 的验证损失最低" />
<figcaption>图 14　「RSI 自进化」任务记录了每轮的学习率、最佳验证损失和下一轮的调整理由。</figcaption>
</figure>

再看测试集上的准确率和答题费用。即使训练参数相同，重训后选出的检查点和分流阈值也可能变化。图 15 中，重训的路由器把更多题交给了 hy4，准确率更高，节省的费用也更少。

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="Agent 对比工作台重训任务 router-lora-1 和仓库中 s-lora16 的检查点、阈值、测试准确率和费用节省率" />
<figcaption>图 15　Agent 将工作台重训任务 router-lora-1 与第 3 章的 s-lora16 结果并列对比。</figcaption>
</figure>

如需按固定参数重训第 3 章的 `s-lora16`，可参考[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-ZH-CN.pdf)和[实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab)。
