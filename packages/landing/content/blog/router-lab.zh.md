---
title: "用 PenguinHarness 开展 AutoResearch，微调一个模型路由器"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "让 Agent 用 LoRA 微调 Qwen3.5-0.8B，按题选择 hy4 或 hy4-flash。从六个公开题库到两轮自主调整，看看 Agent 如何选择训练方案，以及换一批题后能省多少钱。"
---

本文介绍如何使用 PenguinHarness 0.2.22 开展一次模型微调实验。实验中，我们通过自然语言描述需求，由 Agent 完成数据处理、设计并执行微调方案，在测试集上评估微调效果并分析实验结果。

本次实验的需求是微调 Qwen3.5-0.8B，使其能够根据输入问题的难度自动选择答题模型。对于简单问题，使用费用较低的 hy4-flash（No-Think，下文简称 Flash）直接作答。对于复杂问题，则交给能力更强的 hy4 作答。我们希望通过模型路由（Model Routing），在尽可能保持回答准确率的同时降低推理费用。

我们使用 DeepSeek-V4.1-Flash-1017 作为 Agent 的基座模型，向它提出以下微调需求。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="微调需求">
请帮我使用 LoRA 将 Qwen3.5-0.8B 微调成一个模型路由器，使其能够根据输入问题的内容，判断该问题应由 hy4-flash（No-Think）还是 hy4 作答。目标是在准确率尽可能接近全部使用 hy4 的情况下，降低整体推理费用。
请从 Hugging Face 上寻找合适的开源数据集，自行完成数据处理、微调方案设计和模型微调。
微调完成后，请在测试集上对比分析结果，并给出详细的实验报告。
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

**选定检查点后，Agent 才在验证集上确定分流阈值。** 与全部使用 hy4 相比，分流后的验证集准确率最多允许下降 1 个百分点。评估程序逐一比较候选阈值，从满足要求的方案中选出答题费用最低的一种。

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

<figure class="post-figure" data-figure="training-config">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-zh.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="训练清单底部出现已开始训练 router-lora-1 的链接" />
<figcaption>图 3　工作台中的训练配置。图 3、图 4 展示用同一配置重新训练的任务 router-lora-1，本章的评估数据来自公开的 s-lora16 实验。</figcaption>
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

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><figcaption>图 6　选择表中的阈值，查看它在 219 个候选方案中的位置。虚线表示答对 170 道题，位于虚线上或上方的点中，最靠左的方案费用最低。</figcaption></figure>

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

相比全部使用 hy4，**分流后答题费用从 14.76 元降至 12.20 元，节省 17.4%，少答对 5 道题，准确率下降约 1.7 个百分点。** 选择阈值时允许下降 1 个百分点的条件只适用于验证集。换到独立测试集，实际降幅超过了这个目标。

省下的 2.56 元中，约六成来自 WebInstruct。这个题库有 26 道题改用 hy4-flash，节省 1.55 元。Big-Math 改用 hy4-flash 的题更多，共 36 道，却只省了 0.36 元。每道题的调用费用不同，分流题数相近的两个题库，节省的金额也可能相差很大。

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 8　按题库统计改用 Flash 的题数、节省的答题费，以及相对全用 hy4 多答对或少答对的题数。</figcaption></figure>

## 4. 案例分析

### 4.1 微调配置与模型选择

[14 组对照实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md)包括 9 组 LoRA 和 5 组全参数微调。每组单独在验证集上选检查点和阈值，再用同一批测试题评估。

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>图 9　蓝线连接帕累托前沿上的 5 组配置。对每个灰点，都能找到一个花费更少、答对题数更多的蓝点。点击图中的点可查看配置。</figcaption></figure>

如果 300 道题的答题预算是 12 元，图 9 中表现最好的是 `base-1`，花 11.80 元答对了 216 道题。要再多答对 1 道题，费用最低的配置是 `b1-lora16`，需要 14.16 元。

以 `b1-l64-lr5e5` 和 `b1-l64-lr5e5-e5` 为例。两者都预测 Flash 是否至少答错一次，LoRA 秩都是 64，学习率都是 5e-5。训练从 3 轮增加到 5 轮，验证 AUC 从 0.736 升到 0.741。测试时，5 轮的版本把 107 道题交给 Flash，比 3 轮的版本多了 35 道。节省率从 10.2% 提高到 20.9%，代价是少答对 3 道题。

**相同配置下的工作台复训**

用第 3 章的 s-lora16 配置重新训练，验证题的难度分会有变化，选出的检查点和阈值也可能随之改变。下图左列是工作台复训结果，右列是公开结果。这次复训后，交给 hy4 的题目从 212 道增加到 250 道，多答对了 4 道题，节省率降至 6.9%。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="工作台评估对照表，router-lora-1 的验证 AUC 为 0.6755，s-lora16 为 0.6880" />

在图 3 的工作台任务中，Agent 还尝试了两组不同的学习率。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台对比基线和两轮调参结果，原学习率 1e-4 的验证损失最低" />

Agent 先把学习率从 1e-4 提高到 2e-4，再调至 1.5e-4。两次训练的最低验证损失分别为 0.1664 和 0.1670，都高于原来的 0.1659。Agent 保留了原配置。

**Agent 如何在三轮实验中选择模型**

在另一次[自主实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2)中，我们让 PenguinHarness Agent 使用已有数据训练路由器，根据验证结果改进模型，最后测试、部署并报告节省的费用。Agent 使用 DeepSeek V4.1 Flash 和当时的 Router Lab 专用插件，从收到任务到交付报告约用了 26 分钟，中途没有人工干预。

初始模型只预测 Flash 在三次作答中是否出过错，LoRA 秩为 64，学习率为 5e-5。Agent 发现训练损失降到 0.0006 时，验证损失却升到 0.487，判断模型出现了过拟合。它先将学习率减半至 2.5e-5，下一轮又把预测目标改为四档难度标签。

当时的规则是先比较验证准确率，打平后选答题费最低的模型。三版模型都答对了 170 道验证题（85%），费用就成了决定因素。

| 训练方案 | 验证 AUC | 节省率 |
| :--- | ---: | ---: |
| 初始配置 | 0.720 | 24.9% |
| 学习率减半 | 0.730 | 22.1% |
| 改用四档标签 | 0.726 | 28.7% |

Agent 保留了使用四档标签的模型。只对这个版本做了一次测试，准确率为 69.3%，比全用 hy4 低 3 个百分点，答题费节省 24.4%。

在一轮训练中，Agent 用验证 AUC 选择检查点。比较三轮实验时，Agent 则优先看准确率和费用。这就解释了为什么验证 AUC 最高（0.730）的模型没有入选。

### 4.2 准确率要求对分流阈值的影响

回到第 3 节的 `s-lora16`。模型保持不变，只调整验证集至少要答对多少道题。图 10 会找出符合要求的最低费用方案，并显示同一阈值在测试集上的结果。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>图 10　拖动上方滑块调整验证集要求。点「播放」或拖动下方滑块浏览 219 个阈值。虚线是最低答对题数，蓝点是当前方案。测试集只用于查看结果。</figcaption></figure>

把最低要求从 170 道降到 166 道，选出的阈值从 0.192046 升到 0.212763。两种方案在测试集上恰好都答对 212 道，费用却从 12.20 元降到了 10.91 元。这个巧合只有看完测试结果才知道，选阈值时用的全是验证题。

最左边的点看起来贴着零。此时 200 道验证题全由 Flash 回答，答对 144 道，共花 **0.0267 元**。Flash 平均每题只输出 75 个 token，hy4 计入思考过程后平均输出 4,516 个。实验时每百万输出 token 的单价分别为 1 元和 9 元。

### 4.3 只有 Flash 得分的题目

在 300 道测试题中，有 26 道只有 Flash 首次作答得分。逐题检查[作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)，其中 12 道的 hy4 输出达到了 16,384 个 token 的上限。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 11　选择任意一格，比较两个模型在同一组题上的答题费。右上角是只有 Flash 得分的 26 道题。</figcaption></figure>

**没有写完答案。** 一道井字棋题问先手占据中心后获胜的概率。Flash 用 49 个 token 给出了题库接受的答案 0。hy4 用完了全部 16,384 个 token，仍未输出最终答案。现有记录只能说明它被截断了。

**答案格式影响判分。** 一道历史题要求回答美国宪法第十五修正案是否属于妇女参政运动的一部分。标准答案是 `No`。Flash 只写了 `No`，hy4 也以 `No` 开头，随后补充了解释。按这道题的短答案匹配规则，只有 Flash 得分。

这两道题都在路由器交给 Flash 的 88 道题里。相对全用 hy4，换模型让 6 道题由错变对，另有 11 道由对变错，合计少答对 5 道。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 12　每格代表一道改用 Flash 的题。切换到「最后 7 道」，可以看到最接近阈值的 7 道题中，有 5 道只有 hy4 得分。</figcaption></figure>

## 5. 总结

本次实验验证了 PenguinHarness 在模型微调任务中的 AutoResearch 能力。我们只需用自然语言说明微调需求和评估标准，Agent 就能自主处理数据、设计并执行微调方案，在测试集上评估模型表现并分析实验结果。

在第 4.1 节的自主实验中，我们只向 Agent 发送了一条消息。Agent 使用 LoRA 微调 Qwen3.5-0.8B，并根据验证结果先后调整了学习率和训练目标。对比三轮实验的表现后，Agent 选出一个版本，完成了测试和部署。**从提出需求到收到实验报告，整个过程约 26 分钟，无需人工干预。**

[实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab)提供数据、训练配置、预测结果和评估脚本。想在 PenguinHarness 工作台上重训参考模型，可以按照[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-ZH-CN.pdf)操作。
