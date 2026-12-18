---
title: "用 PenguinHarness 开展模型微调的 AutoResearch 实验"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "我们用自然语言向 PenguinHarness 描述模型路由需求。Agent 从 Hugging Face 筛选数据，用 LoRA 微调 Qwen3.5-0.8B，并在测试集上比较分流前后的通过率和推理费用。"
---

本文介绍如何使用 PenguinHarness 0.2.22 开展一次模型微调的 AutoResearch 实验。

本次实验中，我们希望 Agent 帮我们微调 Qwen3.5-0.8B，使其能够根据输入问题的难度自动选择答题模型。对于简单问题，使用费用较低的 hy4-flash（关闭思考模式）直接作答；对于复杂问题，则交给推理能力更强的 hy4（思考强度设置为 high）作答。我们希望通过模型路由的方式，在尽可能保持回答准确率的同时降低推理费用。

实验中，我们通过自然语言描述需求，由 Agent 自主完成数据处理、微调方案设计、模型微调、效果评估和结果分析。在测试集上，与全部使用 hy4 相比，分流后的通过率下降了约 1.7 个百分点，答题费用从 14.76 元降至 12.20 元，节省了 17.4%。

下文将从两个层面介绍本次实验：

- 我们需要完成的工作，包括需求整理、审核数据集、确认微调方案和验收实验结果（各章中单独标注）。
- Agent 自主完成的工作，包括各阶段的具体实验设计、执行过程及结果分析。

## 1. 提出实验需求

实验使用 DeepSeek-V4.1-Flash-1017 作为 Agent 的基座模型。开始时，我们向 Agent 发送以下 Prompt。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="微调需求">
请用 LoRA 微调 Qwen3.5-0.8B，使其作为一个模型路由器，能够根据输入问题的内容，判断该问题应由 hy4-flash 还是 hy4 作答。目标是与全部使用 hy4 相比，验证集通过率最多下降 1 个百分点，并在此前提下尽可能降低推理费用。
请从 Hugging Face 上寻找合适的开源数据集，自行完成数据处理、微调方案设计和模型微调。
微调完成后，请在测试集上对比分析结果，并给出详细的实验报告。
</figure>

## 2. 数据集构建与审核

收到需求后，数据集的构建由 Agent 自主完成。下面先介绍 Agent 的数据处理流程，再在本节末尾说明人工审核的要点。

### 2.1 数据集选择

Agent 从 SuperGPQA、WebInstruct、Big-Math、MMLU-Pro、MATH-500 和 AIME 2025 这六个公开数据集中筛选了 1,500 道题，涵盖数学、自然科学、社会科学和人文等领域。

<figure class="post-figure" data-figure="dataset" data-widget="router-lab-dataset"><figcaption>图 1　各题库的题量和占比。点击扇区或题库名称，查看两个模型在该题库的通过率。</figcaption></figure>

### 2.2 数据标注

每道题由 hy4-flash 独立回答 3 次，hy4 回答 1 次。Agent 共收集了 [6,000 条作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)。每条记录包含模型的回答、得分和推理费用。

统计通过率时，hy4-flash 每道题只算第一次回答。1,500 道题中，hy4-flash 答对了 905 道（60.3%），hy4 答对了 1,092 道（72.8%）。

标注题目难度时，Agent 用 hy4-flash 三次回答的错误率作为难度标签，分为以下四档。

| hy4-flash 答错次数 | 难度标签 | 题目数量 |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

以 MATH-500 中的一道数学题为例。

> 定义运算 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1 的值。

hy4-flash 第一次给出的答案是 47，与标准答案一致，因此这道题计入答对的 905 道题中。后两次 hy4-flash 都回答了 37，三次中答错了两次，难度标签为 0.67。

### 2.3 数据集划分

Agent 先按照题目来源、hy4-flash 三次作答中答对的次数以及 hy4 是否答对进行分组，再从各组中抽取约 20% 的题目，共 300 道，作为独立测试集。

剩余的 1,200 道题中，有 200 道题 hy4-flash 三次都答错，hy4 也没有答对。Agent 剔除这 200 道题，将其余 1,000 道题按 8∶2 的比例划分为训练集和验证集。测试集保留了这类题目。

| 数据集 | 题目数量 | 用途 |
| :--- | ---: | :--- |
| 训练集 | 800 | 微调路由模型 |
| 验证集 | 200 | 选择模型检查点和分流阈值 |
| 测试集 | 300 | 评估分流后的通过率和答题费用 |

<div class="callout callout-info">
<div class="callout-title">数据集审核</div>
<p>在 Agent 完成数据处理后，我们需要审核它筛选的题目，确认题型和难度是否符合实际需求；同时抽查题目的判分结果和难度标签是否正确，并确认训练集、验证集和测试集之间没有重复的题目。</p>
</div>

## 3. 微调方案设计与确认

数据集审核通过后，Agent 自主设计微调方案。下面先介绍 Agent 的方案设计，再在本节末尾说明人工确认的过程。

### 3.1 微调目标

微调的目标是让 Qwen3.5-0.8B 根据题目内容预测 hy4-flash 的出错频率。Agent 将训练集中的 800 道题整理为训练样本，以题目为输入，以第 2.2 节中的难度标签为目标输出。

| 字段 | 内容 |
| :--- | :--- |
| 指令 | 预测轻量模型回答该问题的出错概率，输出一个介于 0 和 1 之间的数值。 |
| 输入 | 定义运算 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1 的值。 |
| 目标输出 | 0.67 |

### 3.2 难度打分与模型分流

对于一道新题，路由模型会分别给出四个难度标签（0.00、0.33、0.67、1.00）的预测概率。将四个标签值按各自的概率做加权平均，就得到一个介于 0 和 1 之间的难度分。分数越高，表示 hy4-flash 越容易答错这道题。

交给 hy4-flash 作答的题目有一个难度分上限，称为分流阈值。微调完成并选定模型检查点后，Agent 在验证集上确定具体的阈值。

- 难度分低于或等于阈值，由 hy4-flash 作答。
- 难度分高于阈值，由 hy4 作答。

提高阈值会把更多题交给 hy4-flash，答题费用通常更低，通过率也可能下降。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 2　路由模型只读题面，给每道题打分。同一批题共用一个分流阈值。</figcaption></figure>

### 3.3 微调参数配置

我们在 Prompt 中指定使用 LoRA 微调 Qwen3.5-0.8B。微调时，基座模型的权重保持不变，只更新 LoRA 参数。

Agent 通过 PenguinHarness 的 LlamaFactory 插件生成训练配置。下表列出了本次实验所用配置 `s-lora16` 的主要参数。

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

### 3.4 评估方案

<div style="--md-table-prose-min:0">

| 评估指标 | 用途 |
| :--- | :--- |
| 训练与验证损失 | 对照两条损失曲线，判断模型是否收敛或出现过拟合 |
| 验证集 AUC | 衡量题目难度排序的准确程度，选择模型检查点 |
| 通过率 | 比较全用 hy4、全用 hy4-flash 和按题分流时答对的题目占比 |
| 答题费与节省率 | 统计答题费用，计算与全用 hy4 相比节省的比例 |

</div>

我们在 Prompt 中要求测试集通过率最多下降 2 个百分点。Agent 在验证集上分别确定模型检查点和分流阈值：模型检查点根据验证集 AUC 选择；分流阈值则由 Agent 将验证集通过率降幅限制在 1 个百分点以内，并从中选择答题费用最低的方案。两者确定后，再在测试集上评估最终的通过率和答题费用。

<div class="callout callout-info">
<div class="callout-title">微调方案确认</div>
<p>开始微调前，我们需要核对微调目标、评估标准、学习率、训练轮数和 LoRA 参数。确认所选 GPU 和预计训练时间符合预算后，在工作台点击「确认并开始训练」。</p>
</div>

<figure class="post-figure" data-figure="training-config">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-zh.webp" width="882" height="1000" style="aspect-ratio:882/1000;width:min(100%,540px)" loading="lazy" alt="Agent 生成的训练配置清单，包括模型、数据集、LoRA 参数、GPU 和预计用时" />
<figcaption>图 3　Agent 生成的训练配置清单。图 3、图 4 展示工作台重训任务 router-lora-1，第 4 章的评估数据来自公开的 s-lora16 实验。</figcaption>
</figure>

## 4. 模型微调与结果验收

### 4.1 模型微调

我们确认微调方案后，Agent 使用 800 道训练题对 Qwen3.5-0.8B 进行 LoRA 微调。每批处理 2 道题，累积 8 批后更新一次参数，相当于每步使用 16 道题。每轮训练 50 步，3 轮共 150 步。

训练程序每隔 25 步在 200 道验证题上计算一次损失，并将当前的模型参数保存为一个检查点（Checkpoint）。本次微调共保存了 6 个检查点。

图 4 中，训练损失整体下降，验证损失在第 75 步短暂回升，之后继续下降。

<figure class="post-figure" data-figure="training-loss">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />
<figcaption>图 4　工作台中的训练损失和验证损失曲线。</figcaption>
</figure>

### 4.2 模型检查点选择

微调结束后，Agent 分别用这 6 个检查点给 200 道验证题打分，通过验证集 AUC 比较各个版本对题目难度的排序效果。

例如，随机选取一道 hy4-flash 首次答错的题和一道首次答对的题。路由模型给前一道题打出更高难度分的概率越大，AUC 就越高。

在 [6 个检查点](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/selection.json)中，第 125 步的验证集 AUC 最高（0.6975），Agent 选择了这个版本。根据公开的逐题预测记录复算，该版本的[验证集 AUC 为 0.688](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json)。

### 4.3 分流阈值选择

选定检查点后，Agent 在 200 道验证题上比较不同分流阈值下的通过率和答题费用。

本次实验采用离线评估。每次调整阈值，评估程序直接从第 2.2 节的作答记录中读取所选模型首次作答的得分和费用，无需重新调用答题模型。

以验证集中的一道排列组合题为例。

> 8 个人围坐在一张圆桌旁，其中指定的 3 个人必须坐在一起。若旋转后相同的座次视为同一种排列，共有多少种不同的排列方式？

路由模型给这道题的难度分约为 0.1823。当阈值为 0.15 时，这道题由 hy4 作答。将阈值提高到 0.20 后，这道题改由 hy4-flash 作答。两者第一次都答对了，答案是 720，但答题费用分别约为 0.013 元和 0.00013 元。

<figure class="post-figure" data-figure="round-table" data-widget="router-lab-example"><figcaption>图 5　圆桌排座题的四个标签概率与难度分。切换阈值，查看同一道题由谁回答、花费多少。</figcaption></figure>

全部使用 hy4 时，200 道验证题中有 172 道回答正确，通过率为 86.0%，答题费用为 8.27 元。本次实验在选择分流阈值时，允许验证集通过率最多下降 1 个百分点。因此，分流后至少要答对 170 道题（85.0%）。

Agent 根据验证集题目的难度分生成了 219 个候选阈值，评估程序逐一计算了每个阈值下的答对题数和答题费用。

<figure class="post-figure" data-figure="validation-choice" data-widget="router-lab-validation"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>图 6　每个点代表一个候选阈值。越靠上，答对的题越多。越靠左，答题费用越低。虚线表示答对 170 道题。</figcaption></figure>

图 6 中，验证集的最高通过率为 86.5%（173/200）。共有 6 个阈值达到这一水平，其中 0.184456 对应的答题费用最低，为 6.57 元。

以图 5 的圆桌排座题为例，它的难度分是 0.182309。将阈值从 0.182261 提高到 0.184456 后，这道题和另外 3 道题都从 hy4 转给了 hy4-flash。两个模型都答对了这 4 道题，所以通过率不变，总费用从 6.69 元降至 6.57 元。

本次实验要求至少答对 170 道题。Agent 在虚线及其上方的点中选择了最靠左的一个，对应的阈值为 0.192046。此时，hy4-flash 回答 58 道题，hy4 回答 142 道题，合计答对 170 道，花费 6.43 元。将阈值提高到 0.20，费用降至 6.08 元，但只能答对 166 道题。

### 4.4 测试集评估结果

Agent 选用第 125 步的检查点，将分流阈值固定为 0.192046，在 300 道测试题上比较全部使用 hy4-flash、全部使用 hy4 和按题目难度分流三种方案。

| 方案 | 答对 | 通过率 | 费用/元 | 节省率 |
| :--- | ---: | ---: | ---: | ---: |
| 全用 hy4-flash | 182 | 60.7% | 0.04 | 99.7% |
| 全用 hy4 | 217 | 72.3% | 14.76 | — |
| **分流** | **212** | **70.7%** | **12.20** | **17.4%** |

表中的费用只包括答题模型的调用费用。节省率以全部使用 hy4 的答题费用为基准。数据标注、模型微调和路由模型自身的推理费用另计。

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>图 7　三种答题方案在同一批 300 道测试题上的通过率与费用。</figcaption></figure>

在分流方案中，路由模型将 88 道题分配给 hy4-flash，其余 212 道题分配给 hy4。

| 答题模型 | 分配题数 | 答对题数 | 通过率 |
| :--- | ---: | ---: | ---: |
| hy4-flash | 88 | 67 | 76.1% |
| hy4 | 212 | 145 | 68.4% |
| 合计 | 300 | 212 | 70.7% |

路由模型将难度分较低的题目分配给了 hy4-flash。hy4-flash 在全部 300 道测试题上的通过率为 60.7%，在分配给它的这 88 道题上达到了 76.1%。

按题目来源统计，分流节省的 2.56 元中，约六成来自 WebInstruct。该题库有 26 道题改由 hy4-flash 作答，节省了 1.55 元。相比之下，Big-Math 有 36 道题改由 hy4-flash 作答，节省了 0.36 元。

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 8　按题库统计改用 hy4-flash 的题数、节省的答题费，以及相对全用 hy4 多答对或少答对的题数。</figcaption></figure>

<div class="callout callout-info">
<div class="callout-title">实验结果验收</div>
<p>我们在 Prompt 中要求通过率最多下降 2 个百分点。与全部使用 hy4 相比，分流后少答对 5 道题，测试集通过率下降约 1.7 个百分点，符合要求。答题费用从 14.76 元降至 12.20 元，节省了 17.4%。</p>
</div>

## 5. 案例分析

### 5.1 两个模型的作答差异

在 300 道测试题中，hy4-flash 答对了 182 道，hy4 答对了 217 道。逐题对比两个模型的作答结果，可以将这 300 道题分为四组。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 9　按两个模型的回答是否正确，将 300 道测试题分为四组。选择任意一组，比较两个模型的答题费用。</figcaption></figure>

有 156 道题两个模型都答对了，还有 57 道题两个模型都答错了。这 213 道题占测试集的 71%，改用 hy4-flash 不影响得分。单看两个模型都答错的 57 道题，hy4 花费了 5.59 元，hy4-flash 的费用还不到 0.01 元。

其余 87 道题中，61 道只有 hy4 答对，26 道只有 hy4-flash 答对。我们查看了这 26 道题的作答记录，其中两道题分别反映了输出长度和答案格式对得分的影响。

- 输出被截断。有 12 道题的 hy4 输出达到了 16,384 个 token 的上限。例如，一道井字棋题问先手占据中心后获胜的概率。hy4-flash 用 49 个 token 给出了题库接受的答案 0，hy4 用完了输出额度，仍未给出最终答案。
- 答案格式不符。一道历史题问美国宪法第十五修正案是否属于妇女参政运动。标准答案是 `No`。hy4-flash 只回答了 `No`，hy4 也以 `No` 开头，随后补充了解释。按这道题的短答案匹配规则，只有 hy4-flash 得分。

如果事先知道两个模型的作答结果，就可以将只有 hy4 答对的 61 道题交给 hy4，其余 239 道题交给 hy4-flash。加上 hy4-flash 答对的 182 道题，合计答对 243 道，费用为 2.88 元。剩下的 57 道题两个模型都答错了，因此这批测试题的理论最高通过率为 81.0%。

### 5.2 不同通过率要求下的分流结果

调整通过率要求后，Agent 可以直接在验证集上重新选择分流阈值，无需再次微调模型。图 10 对比了五种方案在同一批测试题上的表现。

<figure class="post-figure" data-figure="threshold-comparison" data-widget="router-lab-threshold"><figcaption>图 10　选择一行，查看该阈值下两个模型分别回答了多少道题。表中的费用和节省率均按测试集计算。</figcaption></figure>

**优先考虑通过率。** 验证集上最高的通过率为 86.5%（173/200）。达到这一通过率的 6 个阈值中，0.184456 对应的答题费用最低。

按这个阈值分流，80 道测试题改由 hy4-flash 作答。其中 6 道由错变对，6 道由对变错，最终仍答对 217 道。与全部使用 hy4 相比，通过率同为 72.3%，费用从 14.76 元降至 12.57 元，节省了 14.8%。

**允许验证集通过率下降 1 个百分点。** 第 4 章采用了这一标准。阈值提高到 0.192046 后，分给 hy4-flash 的测试题从 80 道增加到 88 道，费用降至 12.20 元，答对题数从 217 道降至 212 道。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 11　按难度分从低到高排列交给 hy4-flash 的 88 道题。每格表示相对全用 hy4，这道题的得分是否发生变化。</figcaption></figure>

在这 88 道题中，改用 hy4-flash 后有 6 道由错变对，11 道由对变错，合计少答对 5 道题。

按难度分从低到高排列这 88 道题，两个模型在前 81 道题上答对的题数相同。最接近阈值的 7 道题中，有 5 道只有 hy4 答对，另外 2 道换用 hy4-flash 不影响得分。

将验证集通过率允许的降幅放宽到 3 个百分点后，Agent 选出的阈值为 0.212763。测试集仍答对 212 道题，费用进一步降至 10.91 元。不过在验证集上，0.212763 只答对了 166 道题（83.0%），未达到至少答对 170 道题（85.0%）的标准。由于分流阈值必须在测试前根据验证集确定，不能根据测试集结果反推，因此实验选用了 0.192046。

**优先考虑费用。** 当阈值提高到 0.515833 时，全部 300 道测试题都由 hy4-flash 作答，费用仅为 0.0428 元，通过率降至 60.7%（182/300）。

费用差异主要来自输出单价和输出长度。每百万个输出 token，hy4-flash 收费 1 元，hy4 收费 9 元。在这 300 道测试题上，hy4-flash 平均每题输出约 82 个 token，hy4 计入思考过程后平均输出约 5,387 个。

**同样答对 217 道题，费用还能降到多少？**

按阈值 0.184456 分流，答对 217 道题的费用为 12.57 元。利用两个模型在每道题上的得分和费用，我们可以推算两种理想情况下的最低费用。

如果要求每道题的得分都与使用 hy4 时相同，可以把两个模型都答对或都答错的 213 道题交给 hy4-flash，其余 87 道题仍由 hy4 作答。这样，答题费用可以降至 5.71 元。

如果只要求总分不变，可以从全部使用 hy4-flash 的情况算起。hy4-flash 能答对 182 道，距离 217 道还差 35 道。

对于只有 hy4 答对的 61 道题，我们逐题计算改用 hy4 需要多花多少钱。把差价最小的 35 道题交给 hy4，另外 265 道测试题交给 hy4-flash，就能以最低的费用答对 217 道题，共花费 0.73 元。

<figure class="post-figure" data-figure="equal-pass-cost" data-widget="router-lab-equal-pass-cost"><figcaption>图 12　四种方案都答对了 217 道题。前两项为测试集评估结果，后两项根据已知的逐题得分和费用推算。节省率以全部使用 hy4 为基准。</figcaption></figure>

这次微调中，路由模型学习的是 hy4-flash 在每道题上的出错频率。下一步可以尝试让它预测哪些题换用 hy4 能由错变对，以及每道题会增加多少费用，再比较两种方案在相同通过率下的答题费用。

## 6. 总结

本次实验验证了 PenguinHarness 在模型微调任务中的 AutoResearch 能力。我们用自然语言提出微调需求，明确通过率和费用要求，审核数据集并确认微调方案。Agent 完成了数据处理、微调方案设计、模型微调、测试和结果分析。

在 300 道测试题上，与全部使用 hy4 相比，分流后的通过率下降了约 1.7 个百分点，符合我们提出的降幅不超过 2 个百分点的要求。答题费用从 14.76 元降至 12.20 元，节省了 17.4%。

本次实验使用的数据集、微调配置、评估代码和逐题作答记录均已在 [Router Lab 实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab) 中公开。

## 附录：在 PenguinHarness 中开展 AutoResearch 实验

下面介绍如何使用 PenguinHarness 和 LlamaFactory 插件开展模型微调的 AutoResearch 实验。

### 第一步：配置 Agent

打开 [PenguinHarness 桌面端](https://penguin.ooo/download)，在「模型库」中填写 API Key，选择 Agent 使用的模型。我们用的是 DeepSeek V4.1 Flash。

在「智能体 → 手动创建」中，将运行位置设为配有 NVIDIA 显卡的 Linux 主机。如果显卡在远程服务器上，先到「机器管理」中通过 SSH 添加这台服务器。

下载 [LlamaFactory 插件](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0)的 `.tgz` 文件。在「插件」页切换到同一台主机，选择「导入插件 → 文件」，将插件安装到刚创建的 Agent。

<figure class="post-figure" data-figure="agent-plugin">
<img class="mx-auto my-4 max-w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-zh.webp" width="896" height="716" style="aspect-ratio:896/716;width:min(100%,448px)" loading="lazy" alt="LlamaFactory 已安装到 my-gpu-server 上的 LlamaFactory Lab 智能体" />
<figcaption>图 13　LlamaFactory 已添加到服务器 my-gpu-server 上的 LlamaFactory Lab。</figcaption>
</figure>

### 第二步：发送微调需求

新建与 Agent 的对话，选择一个空文件夹作为工作区，发送以下 Prompt。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="使用公开数据开展微调实验">
请用 LoRA 微调 Qwen3.5-0.8B，使其作为一个模型路由器，能够根据输入问题的内容，判断该问题应由 hy4-flash 还是 hy4 作答。目标是与全部使用 hy4 相比，验证集通过率最多下降 1 个百分点，并在此前提下尽可能降低推理费用。
请从 Hugging Face 上寻找合适的开源数据集，自行完成数据处理、微调方案设计和模型微调。
微调完成后，请在测试集上对比分析结果，并给出详细的实验报告。
</figure>

收到 Agent 提交的数据集和微调方案后，按照第 2、3 章的要点进行审核。确认无误后，点击「确认并开始训练」，打开任务链接即可查看训练进度和损失曲线。

### 第三步：查看实验报告

查看实验报告时，可以先比较 Agent 每轮调整的参数和对应的验证结果。以图 14 为例，Agent 尝试了两个新的学习率，验证损失都高于初始方案，最终保留了原来的学习率 1e-4。

<figure class="post-figure" data-figure="learning-rate-example">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台记录两次学习率调整的依据，初始学习率 1e-4 的验证损失最低" />
<figcaption>图 14　「RSI 自进化」任务记录了每轮的学习率、最佳验证损失和下一轮的调整理由。</figcaption>
</figure>

最后，对照 Prompt 中提出的要求，检查测试集通过率的降幅和答题费用的节省比例。图 15 对比了本次重训和第 4 章的实验结果。重训后的路由模型将更多题目分配给了 hy4，测试集通过率更高，节省的答题费用也更少。

<figure class="post-figure" data-figure="rerun-report">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="Agent 对比工作台重训任务 router-lora-1 和第 4 章中 s-lora16 的检查点、阈值、测试通过率和费用节省率" />
<figcaption>图 15　Agent 将工作台重训任务 router-lora-1 与第 4 章的 s-lora16 结果并列对比。</figcaption>
</figure>

如需按固定参数重训第 4 章的 `s-lora16`，可参考[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-ZH-CN.pdf)。
