---
title: "用 PenguinHarness 开展模型微调的 AutoResearch 实验"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "我们提出通过率和费用要求，审核数据集、确认微调方案。Agent 用 LoRA 微调 Qwen3.5-0.8B，让它在 hy4-flash 和 hy4 之间分流，并在测试集上评估效果。"
---

本文以模型微调为例，介绍如何使用 PenguinHarness 0.2.22 开展 AutoResearch 实验。实验中，我们通过自然语言描述需求，由 Agent 完成数据处理、设计并执行微调方案，在测试集上评估微调效果并分析实验结果。

本次实验的需求是微调 Qwen3.5-0.8B，使其能够根据输入问题的难度自动选择答题模型。对于简单问题，使用费用较低的 hy4-flash（关闭思考模式）直接作答；对于复杂问题，则交给推理能力更强的 hy4（思考强度设置为 high）作答。我们希望通过模型路由的方式，在尽可能保持回答准确率的同时降低推理费用。

我们使用 DeepSeek-V4.1-Flash-1017 作为 Agent 的基座模型。以下是提示词示例。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="微调需求">
请用 LoRA 微调 Qwen3.5-0.8B，让它根据题面判断该由 hy4-flash 还是 hy4 作答。与全用 hy4 相比，测试集通过率最多下降 2 个百分点。在这个范围内，尽可能降低答题费用。
请从 Hugging Face 上寻找合适的开源数据集，自行完成数据处理并设计微调方案。把数据集和微调方案发给我，等我确认后再开始微调。
微调完成后，请在测试集上比较全用 hy4-flash、全用 hy4 和按题分流三种方案的通过率与费用，分析结果并给出实验报告。
</figure>

## 1. 数据集构建

### 1.1 数据集选择

Agent 从 SuperGPQA、WebInstruct、Big-Math、MMLU-Pro、MATH-500 和 AIME 2025 这[六个公开数据集](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md#sources)中筛选了 1,500 道题，涵盖数学、自然科学、社会科学和人文等领域。

每道题由 hy4-flash（下文简称 Flash）独立作答 3 次，hy4 作答 1 次。Agent 记录了每次的答案、得分和费用，共 [6,000 条记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)。

**通过率按首次作答统计。** 在这 1,500 道题中，Flash 答对 905 道（60.3%），hy4 答对 1,092 道（72.8%）。

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>图 1　各题库的题量和占比。点击横条查看两个模型在该题库的通过率，再次点击查看全部题库。</figcaption></figure>

### 1.2 数据标注

Agent 将 Flash 每道题答错的次数除以 3，得到该题的难度标签。

| hy4-flash 答错次数 | 难度标签 | 题目数量 |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

以 MATH-500 中的一道数学题为例。

> 定义运算 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1 的值。

标准答案是 47。Flash 三次分别回答 47、37、37，答错 2 次，难度标签为 0.67。

### 1.3 数据集划分

Agent 按题目来源、Flash 答对的次数和 hy4 是否答对分组，从各组抽取约 20% 的题目，共 300 道，作为测试集。

余下 1,200 道题中，有 200 道题的 4 次作答全部错误。Agent 剔除这 200 道题，将剩下的 1,000 道题按 8∶2 划分为训练集和验证集。测试集保留了这类题目。

| 数据集 | 题目数量 | 用途 |
| :--- | ---: | :--- |
| 训练集 | 800 | 微调路由模型 |
| 验证集 | 200 | 选择模型检查点和分流阈值 |
| 测试集 | 300 | 评估分流后的通过率和答题费用 |

<div class="callout callout-info">
<div class="callout-title">数据集审核</div>
<p>核对题型和占比是否符合需求，抽查判分和难度标签，检查三个集合之间有无重复题目。检查测试集是否保留了 4 次作答都错的题目。</p>
</div>

## 2. 微调方案设计

### 2.1 微调目标

Agent 将题面和难度标签配成训练样本。微调后的 Qwen3.5-0.8B 只读题面，预测 Flash 的出错频率。

| 字段 | 内容 |
| :--- | :--- |
| 指令 | 预测轻量模型回答该问题的出错概率，输出一个介于 0 和 1 之间的数值。 |
| 输入 | 定义运算 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1 的值。 |
| 目标输出 | 0.67 |

### 2.2 难度打分与模型分流

路由模型给出四个难度标签（0.00、0.33、0.67、1.00）各自的概率。按这些概率对标签值做[加权平均](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py)，得到 0 到 1 之间的难度分。分数越高，Flash 越可能答错。

交给 Flash 的题目有一个难度分上限，称为**分流阈值**。微调结束、选好模型检查点后，Agent 在验证集上确定这个值。

- 难度分低于或等于阈值，由 hy4-flash 作答。
- 难度分高于阈值，由 hy4 作答。

提高阈值会把更多题交给 Flash，答题费用通常更低，通过率也可能下降。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 2　路由模型只读题面，给每道题打分。同一批题共用一个分流阈值。</figcaption></figure>

### 2.3 微调参数配置

Agent 用 PenguinHarness 的 LlamaFactory 插件生成微调配置。本文以 [s-lora16](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml) 为例，冻结 Qwen3.5-0.8B 的原始权重，只更新 LoRA 参数。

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

### 2.4 评估方案

<div style="--md-table-prose-min:0">

| 评估指标 | 用途 |
| :--- | :--- |
| 训练与验证损失 | 对照两条损失曲线，判断模型是否收敛或出现过拟合 |
| 验证集 AUC | 衡量题目难度排序的准确程度，选择模型检查点 |
| 通过率 | 比较全用 hy4、全用 Flash 和按题分流时答对的题目占比 |
| 答题费与节省率 | 统计答题费用，计算与全用 hy4 相比节省的比例 |

</div>

Agent 在验证集上选择模型检查点和分流阈值，固定两者后再评估测试集。

<div class="callout callout-info">
<div class="callout-title">微调方案确认</div>
<p>确认微调目标和评估标准，核对学习率、训练轮数和 LoRA 参数。检查 GPU 和预计用时是否符合预算，再点击「确认并开始训练」。</p>
</div>

<figure class="post-figure" data-figure="training-config">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-zh.webp" width="882" height="1000" style="aspect-ratio:882/1000;width:min(100%,540px)" loading="lazy" alt="Agent 生成的训练配置清单，包括模型、数据集、LoRA 参数、GPU 和预计用时" />
<figcaption>图 3　Agent 生成的训练配置清单。图 3、图 4 展示工作台重训任务 router-lora-1，第 3 章的评估数据来自公开的 s-lora16 实验。</figcaption>
</figure>

## 3. 模型微调与实验结果

### 3.1 模型微调

我们确认方案后，Agent 在 800 道训练题上启动微调。每批 2 道题，累积 8 批后更新一次参数。每步用 16 道题，每轮 50 步，3 轮共 150 步。

每隔 25 步，训练程序在 200 道验证题上计算损失，保存一次模型参数。3 轮共保存 6 个检查点（Checkpoint）。

图 4 中，训练损失整体下降，验证损失在第 75 步短暂回升，之后继续下降。

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />
<figcaption>图 4　工作台中的训练损失和验证损失曲线。</figcaption>
</figure>

### 3.2 模型检查点选择

Agent 分别用 6 个检查点给 200 道验证题打分，用 AUC 衡量难度排序的效果。随机抽取一道 Flash 首次答错的题和一道首次答对的题，路由模型越常给前者更高的难度分，AUC 就越高。

[检查点记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json)中，**第 125 步**的验证集 AUC 最高（0.6975），Agent 选用了这个版本。按公开的逐题预测结果复算，[验证集 AUC 为 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json)。图 9 采用复算值。

### 3.3 分流阈值选择

Agent 根据选定检查点的预测结果，对不同的分流阈值做**离线评估**。每换一个阈值，评估程序就按题号读取所选模型首次作答的得分和费用，无需重新调用答题模型。

以验证集中的一道排列组合题为例。

> 8 个人围坐在一张圆桌旁，其中指定的 3 个人必须坐在一起。若旋转后相同的座次视为同一种排列，共有多少种不同的排列方式？

路由模型预测这道题的难度分约为 **0.1823**。将阈值从 0.15 提高到 0.20，答题模型就会从 hy4 换成 hy4-flash。两者首次作答都给出了正确答案 720，费用分别约为 0.013 元和 0.00013 元。

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>图 5　圆桌排座题的四个标签概率与难度分。切换阈值，查看同一道题由谁回答、花费多少。</figcaption></figure>

全用 hy4 时，200 道验证题答对 172 道（86.0%），花费 8.27 元。按[本次实验的设置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/tables.py#L31)，分流后的验证集通过率最多下降 1 个百分点，即**至少答对 170 道（85.0%）**。

每道验证题的难度分都是一个候选阈值。Agent 还在 0 到 1 之间每隔 0.05 取一个值。去掉重复值后，[评估程序](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/src/router_lab/evaluate.py)逐一计算了 219 个阈值对应的答对题数和费用。

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>图 6　切换阈值，蓝点会标出对应的答题费和答对题数。虚线表示答对 170 道。</figcaption></figure>

**达标方案中，阈值 0.192046 对应的费用最低。** Flash 回答 58 道题，hy4 回答 142 道，合计答对 170 道，花费 6.43 元。阈值提高到 0.20，费用降至 6.08 元，答对题数也降至 166 道。

### 3.4 测试集评估结果

Agent 固定第 125 步的检查点和 0.192046 的分流阈值，在 300 道测试题上比较三种方案。

| 方案 | 答对 | 通过率 | 费用/元 | 节省率 |
| :--- | ---: | ---: | ---: | ---: |
| 全用 Flash | 182 | 60.7% | 0.04 | 99.7% |
| 全用 hy4 | 217 | 72.3% | 14.76 | — |
| **分流** | **212** | **70.7%** | **12.20** | **17.4%** |

节省率以全用 hy4 的答题费为基准。数据标注、微调和路由模型的推理费用另计。

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>图 7　三种答题方案在同一批 300 道测试题上的通过率与费用。</figcaption></figure>

路由模型把 88 道题分给 Flash，212 道分给 hy4。

| 答题模型 | 分配题数 | 答对题数 | 通过率 |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| 合计 | 300 | 212 | 70.7% |

Flash 在分给它的 88 道题中答对 67 道，通过率为 76.1%。它在全部 300 道题上的通过率为 60.7%。

分流共节省 2.56 元，其中约六成来自 WebInstruct。这个题库有 26 道题改用 Flash，节省 1.55 元。Big-Math 有 36 道题改用 Flash，节省 0.36 元。

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 8　按题库统计改用 Flash 的题数、节省的答题费，以及相对全用 hy4 多答对或少答对的题数。</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">实验结果验收</div>
<p>与全用 hy4 相比，分流后少答对 5 道题，测试集通过率下降约 1.7 个百分点，符合提示词中「最多下降 2 个百分点」的要求。答题费用从 14.76 元降至 12.20 元，节省 17.4%。</p>
</div>

### 3.5 不同微调配置的对比

`s-lora16` 是实验仓库公布的 [14 组微调配置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md)之一。其中 9 组使用 LoRA，5 组微调全部参数。每组都在验证集上选好检查点和阈值，再用同一批 300 道测试题评估。

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>图 9　蓝线连接帕累托前沿上的 5 组配置。对每个灰点，都能找到一个花费更少、答对题数更多的蓝点。悬停查看费用和答对题数，点选查看配置。</figcaption></figure>

如果 300 道题的答题预算是 12 元，图 9 中的 `base-1` 答对的题最多，花 11.80 元答对 216 道。要再多答对 1 道，最低费用升至 14.16 元，对应的配置是 `b1-lora16`。

另有两组配置都用 LoRA，秩为 64，学习率为 5e-5，预测 Flash 三次作答是否至少错一次。训练从 3 轮增加到 5 轮，验证集 AUC 从 0.736 升至 0.741。测试集上，5 轮的模型多分了 35 道题给 Flash，节省率从 10.2% 提高到 20.9%，少答对 3 道题。

## 4. 案例分析

### 4.1 Agent 如何根据验证结果调整微调方案

在另一次[自主微调实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2)中，Agent 根据验证结果连续做了三轮实验。第一轮用 LoRA 微调 5 个周期，秩为 64，学习率为 5e-5，预测 Flash 在三次作答中是否至少答错一次。

第一轮训练损失降至 0.0006，验证损失升至 0.487，出现过拟合迹象。

第二轮，Agent 将学习率减半。验证集 AUC 从 0.720 升至 0.730，答对题数不变，费用节省率从 24.9% 降至 22.1%。

第三轮，Agent 将预测目标改为第 1.2 节的四档难度标签。

| 轮次 | 主要调整 | 验证 AUC | 验证集答对 | 验证集节省率 |
| :--- | :--- | ---: | ---: | ---: |
| 第一轮 | 初始配置 | 0.720 | 170/200 | 24.9% |
| 第二轮 | 学习率降至 2.5e-5 | 0.730 | 170/200 | 22.1% |
| 第三轮 | 改用四档难度标签 | 0.726 | 170/200 | **28.7%** |

每轮训练中，Agent 按验证集 AUC 选择检查点。比较三轮结果时，先看验证集通过率，通过率相同再看费用。三轮都答对 170 道题，**Agent 保留了费用最低的第三轮模型**。

Agent 在测试集上评估了第三轮模型，随后完成部署。该模型的通过率为 69.3%，比全用 hy4 低 3 个百分点，答题费节省了 24.4%。

我们只发了一条消息，约 26 分钟后收到了三轮实验的报告。

### 4.2 两个模型的得分差异

在 300 道测试题中，hy4 答对 217 道，Flash 答对 182 道。逐题对照，**61 道只有 hy4 答对，26 道只有 Flash 答对**。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 10　行表示 Flash 的首次作答结果，列表示 hy4 的首次作答结果。选择任意一格，比较两个模型回答这组题的费用。</figcaption></figure>

两个模型都答对的 156 道题，hy4 花了 3.48 元，Flash 花了 0.03 元。两个模型都答错的 57 道题，hy4 花了 5.59 元，Flash 花了不到 0.01 元。这两组共 **213 道题（71%）**，换用 Flash 不影响得分。

只有 Flash 得分的 26 道题中，以下两道的[作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)分别显示了输出长度和答案格式对得分的影响。

- **输出被截断。** 有 12 道题的 hy4 输出达到了 16,384 个 token 的上限。例如，一道井字棋题问先手占据中心后获胜的概率。Flash 用 49 个 token 给出了题库接受的答案 0，hy4 用完了输出额度，仍未给出最终答案。
- **答案格式不符。** 一道历史题问美国宪法第十五修正案是否属于妇女参政运动。标准答案是 `No`。Flash 只回答了 `No`，hy4 也以 `No` 开头，随后补充了解释。按这道题的短答案匹配规则，只有 Flash 得分。

[理想对照（Oracle）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md)按已知结果分配题目。Flash 回答它能答对的 182 道题，hy4 回答剩余 118 道，答对其中 61 道。合计答对 **243 道（81.0%）**，花费 8.47 元，节省 42.6%。实际分流时，路由模型只能看到题面。

### 4.3 不同通过率要求下的分流结果

我们可以调整验证集的通过率要求，让 Agent 重新选阈值，无需重新微调。全用 hy4 能答对 172 道验证题。允许通过率下降 1 个百分点，分流后至少要答对 170 道。允许下降 3 个百分点，最低要求降至 166 道。

图 11 使用第 3 章的 `s-lora16`。每一行都在验证集上选出达标且费用最低的阈值，再用它评估 300 道测试题。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>图 11　点击表格中的一行，查看对应的分流结果。上方滑块调整验证集最低答对题数，下方滑块可逐一查看 219 个候选阈值。</figcaption></figure>

**验证集通过率最高。** 在答对 173 道验证题（86.5%）的方案中，阈值 0.184456 对应的费用最低。测试集上，80 道题交给 Flash，合计答对 217 道，与全用 hy4 持平，费用节省 14.8%。

**答题费用最低。** 阈值升至 0.515833 时，全部题目都交给 Flash。图中最左侧的点接近零，200 道验证题实际花费 0.0267 元。300 道测试题花费 0.0428 元，答对 182 道。Flash 每百万输出 token 收费 1 元，hy4 收费 9 元。在测试集上，Flash 平均每题输出 82 个 token，hy4 计入思考过程后约为 5,387 个。

**验证集通过率最多下降 1 个百分点。** 第 3 章选出的阈值为 0.192046，测试集上有 88 道题交给 Flash。与阈值 0.184456 相比，多分了 8 道题给 Flash，费用从 12.57 元降至 12.20 元，答对题数从 217 道降至 212 道。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 12　按难度分从低到高排列交给 Flash 的 88 道题。每格表示相对全用 hy4，这道题的得分是否发生变化。</figcaption></figure>

这 88 道题里，61 道两个模型都答对，10 道都答错。改用 Flash 后，6 道由错变对，11 道由对变错，合计少答对 5 道。

将这 88 道题按难度分从低到高排列，前 81 道多答对和少答对的题数恰好抵消。最接近阈值的 7 道题中，5 道只有 hy4 答对，另 2 道得分不变。

把验证集最低要求从 170 道放宽到 166 道后，Agent 选出的阈值为 0.212763。在这批测试题上，答对题数仍为 212 道，费用从 12.20 元降到 10.91 元。

## 5. 总结

这次 AutoResearch 实验中，我们用自然语言提出微调需求，明确通过率和费用要求，审核数据集、确认微调方案，最后按测试集结果验收。

PenguinHarness 中的 Agent 完成了数据筛选与标注、微调方案设计、模型微调和结果分析。在多轮实验中，Agent 还根据验证结果调整了学习率和预测目标。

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
请用 LoRA 微调 Qwen3.5-0.8B，让它根据题面在 hy4-flash（关闭思考）和 hy4（默认思考强度）之间分流。请使用 https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab 中的数据划分、作答记录和评估程序。
先把数据集划分、标注样例和 s-lora16 训练配置发给我，等我确认后再开始微调。根据损失曲线和验证结果，自行决定是否再做一到两轮实验。每轮只改一项，记录调整的理由和效果。
只用验证集选择模型和分流阈值。与全用 hy4 相比，验证集通过率最多下降 1 个百分点，选择达标方案中答题费用最低的一个。在 300 道测试题上评估一次。报告各轮验证结果和选择依据，比较全用 hy4、全用 hy4-flash 和分流三种方案的通过率与费用。检查分流后的测试集通过率比全用 hy4 下降了多少，是否在 2 个百分点以内。
</figure>

按第 1、2 章的要点审核数据集、确认微调方案。点击「确认并开始训练」，打开任务链接查看训练进度和损失曲线。

### 第三步：查看实验报告

先核对每轮调整和验证结果。图 14 中，Agent 试了两个新的学习率，验证损失都高于初始方案，最终保留了原来的学习率 1e-4。

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台记录两次学习率调整的依据，初始学习率 1e-4 的验证损失最低" />
<figcaption>图 14　「RSI 自进化」任务记录了每轮的学习率、最佳验证损失和下一轮的调整理由。</figcaption>
</figure>

再对照提示词里的通过率要求验收测试结果，查看节省的答题费。图 15 中，重训后选出的路由模型把更多题交给了 hy4，测试集通过率更高，节省的费用更少。

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="Agent 对比工作台重训任务 router-lora-1 和仓库中 s-lora16 的检查点、阈值、测试通过率和费用节省率" />
<figcaption>图 15　Agent 将工作台重训任务 router-lora-1 与第 3 章的 s-lora16 结果并列对比。</figcaption>
</figure>

如需按固定参数重训第 3 章的 `s-lora16`，可参考[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-ZH-CN.pdf)和[实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab)。
