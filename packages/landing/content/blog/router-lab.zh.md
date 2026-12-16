---
title: "用 PenguinHarness 开展 AutoResearch，微调一个模型路由器"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "让 Agent 用 LoRA 微调 Qwen3.5-0.8B，按题选择 hy4 或 hy4-flash。从六个公开题库到两轮自主调整，看看 Agent 如何选择训练方案，以及换一批题后能省多少钱。"
---

本文介绍如何使用 PenguinHarness 0.2.22 开展一次模型微调实验。实验中，我们通过自然语言描述需求，由 Agent 完成数据处理、设计并执行微调方案，在测试集上测试微调效果并分析实验结果。

本次实验的需求是微调 Qwen3.5-0.8B，使其能够根据输入问题的难度自动选择答题模型。对于简单问题，使用费用较低的 hy4-flash（No-Think，下文简称 Flash）直接作答。对于复杂问题，则交给能力更强的 hy4 作答。我们希望通过模型路由，在尽可能保持回答准确率的同时降低推理费用。

本次实验使用 DeepSeek-V4.1-Flash-1017 作为 Agent 的基座模型。我们向 Agent 提出的需求如下。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="给 Agent 的任务（整理版）">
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

hy4-flash 三次作答的结果分别为 47、37、37，其中仅第一次回答正确，因此该题的难度标签为 2 ÷ 3 ≈ 0.67。

### 1.3 数据集划分

数据集划分情况如下。

| 数据集 | 题目数量 | 用途 |
| :--- | ---: | :--- |
| 训练集 | 800 | 微调路由模型 |
| 验证集 | 200 | 选择模型检查点和分流阈值 |
| 测试集 | 300 | 评估路由模型的准确率和推理费用 |

测试集从全部 1,500 道题中分层抽取。按题目来源、hy4-flash 答对的次数和 hy4 是否答对分组，每组抽取约 20%，共 300 道题。

余下 1,200 道题中，有 200 道题两个模型的四次作答全错。这些记录无法体现切换模型带来的收益，因此不参与训练和验证。剩下 1,000 道题按 8∶2 划分为训练集和验证集。

## 2. 模型微调与评估

### 2.1 路由模型学什么

同一批作答记录可以生成不同的训练目标。以刚才那道算式题为例，模型可以学着预测错误比例 `0.67`、错误次数 `2`，也可以只回答「Flash 有没有答错过」。最后一种把问题简化成了二分类，却也把偶尔出错和三次全错的题归到了同一类。

我们用 LlamaFactory 比较了这些训练目标。下面用公开的 [s-lora16 配置](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml) 说明训练和评估过程。它以题面为输入，学习输出四个难度标签中的一个。

### 2.2 训练配置与实验迭代

在 PenguinHarness 的 LlamaFactory 工作台里，Agent 可以准备数据、生成训练配置并启动任务。下面的截图来自工作台对公开配置的重训，任务名为 `router-lora-1`。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-zh.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="训练清单底部出现已开始训练 router-lora-1 的链接" />

这组配置冻结了 Qwen3.5-0.8B 的原始权重，只训练 LoRA 参数。秩为 16，Alpha 为 32，Dropout 为 0.05，学习率为 1e-4。单卡每批处理 2 道题，累积 8 批后更新一次参数。800 道题每轮更新 50 次，训练 3 轮共 150 步。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />

每 25 步做一次验证。第 75 步的验证损失短暂上升，之后又继续下降。如果只看这一个点，很容易过早停止训练。看完曲线，还可以让 Agent 固定其他参数，只调整学习率，观察下一轮的验证损失。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台对比基线和两轮调参结果，原学习率 1e-4 的验证损失最低" />

图中，Agent 发现训练后期的验证损失趋于平稳，先把学习率从 1e-4 提高到 2e-4，再回调到 1.5e-4。两次训练的最低验证损失分别为 0.1664 和 0.1670，都高于原来的 0.1659。Agent 保留了原配置。

### 2.3 从难度标签到模型打分

看一道验证题。8 人围坐一桌，指定的 3 人必须坐在一起，旋转后相同的坐法只算一种。共有多少种坐法？

Flash 三次都答对了，难度标签是 0.00。路由器只看题面，给四个标签分配的概率分别约为 71.9%、11.0%、7.6% 和 9.5%。取概率最大的标签会得到 0.00，和许多简单题一样。为了区分这些题，[打分程序](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py) 用四个概率对标签值加权平均，得到这道题的**预测难度分 0.182309**。

我们用验证集 AUC 衡量排序能力。随机取一道 Flash 首次答错的题和一道首次答对的题，路由器能否给前者更高的分数？按这项指标比较六个检查点，公开的 `s-lora16` 保留了第 125 步的模型。

### 2.4 在验证集上确定分流阈值

**难度分**是路由器对每道题的预测，**分流阈值**是所有题共用的分界线。分数不超过阈值就选 Flash，超过阈值就选 hy4。圆桌题得分约 0.18。阈值设为 0.15，题交给 hy4。调到 0.20，同一道题就交给了 Flash。两边第一次都答对了，答案都是 720，费用分别约为 0.013 元和 0.00013 元。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 2　提高阈值后，路由器会把更多题交给 Flash，无需重新微调。</figcaption></figure>

阈值升到某道题的分数时，这道题才会改由 Flash 作答。因此，我们把每道验证题的难度分都作为候选阈值，再补上 0、0.05、0.10 等间隔为 0.05 的值，直到 1。去掉重复值后，共有 219 个候选阈值。

两边的作答记录已经保存。每次换阈值，评估程序按题号读取所选模型的首次作答，累计得分和费用。比较这 219 种方案，无需让两个模型重复答题。

全用 hy4，200 道验证题能答对 172 道。我们允许准确率最多下降 1 个百分点，也就是至少答对 170 道。满足要求且费用最低的阈值是 **0.192046**，答对 170 道，花费 6.43 元。

## 3. 实验结果

### 3.1 测试集上的准确率与费用

固定模型和阈值后，`s-lora16` 在 300 道测试题上答对 212 道，准确率为 70.7%。与全用 hy4 相比，**答题费从 14.76 元降到 12.20 元，节省 17.4%，少答对 5 道题**。这里仅计算答题模型的费用，数据采集、训练和路由器推理的开销另计。

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>图 3　三种策略的首次作答结果。验证集上允许下降 1 个百分点，测试集上实际下降约 1.7 个百分点。</figcaption></figure>

路由器把 88 道题交给 Flash，答对 67 道。剩下 212 道交给 hy4，答对 145 道。省下的 2.56 元中，约六成来自 WebInstruct。这个题库换了 26 道题，省了 1.55 元。Big-Math 换了 36 道，却只省了 0.36 元。费用取决于换掉了哪些调用。

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 4　按题库统计改用 Flash 的题数、节省的答题费，以及相对全用 hy4 多答对或少答对的题数。</figcaption></figure>

### 3.2 不同微调配置的表现

[14 组对照实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.md)包括 9 组 LoRA 和 5 组全参数微调。每组单独在验证集上选检查点和阈值，再用同一批测试题评估。

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>图 5　点击散点或从菜单选择配置。越靠左，答题费越低。越靠上，答对的题越多。</figcaption></figure>

以 `b1-l64-lr5e5` 和 `b1-l64-lr5e5-e5` 为例。两者都预测 Flash 是否至少答错一次，LoRA 秩都是 64，学习率都是 5e-5。训练从 3 轮增加到 5 轮，验证 AUC 从 0.736 升到 0.741。测试时，5 轮的版本把 107 道题交给 Flash，比 3 轮的版本多了 35 道。节省率从 10.2% 提高到 20.9%，代价是少答对 3 道题。

同一配置重训，选出的检查点和阈值也会变化。下面是 Agent 对工作台重训（左）和公开结果（右）的比较。重训后，交给 hy4 的题目从 212 道增加到 250 道，多答对了 4 道题，节省率降至 6.9%。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="工作台评估对照表，router-lora-1 的验证 AUC 为 0.6755，s-lora16 为 0.6880" />

## 4. 案例分析

### 4.1 三轮验证准确率相同，Agent 怎么选

在一次[早期的自主实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/pull/2)中，我们让 PenguinHarness Agent 使用已有数据训练路由器，根据验证结果改进模型，最后测试、部署并报告节省的费用。Agent 使用 DeepSeek V4.1 Flash 和当时的 Router Lab 专用插件，从收到任务到交付报告约用了 26 分钟，中途没有人工干预。

初始模型采用二分类目标，LoRA 秩为 64，学习率为 5e-5。Agent 发现训练损失降到 0.0006 时，验证损失却升到 0.487，判断模型出现了过拟合。它先将学习率减半至 2.5e-5，下一轮又把预测目标改为四档难度标签。

当时的规则是先比较验证准确率，打平后选答题费最低的模型。三版模型都答对了 170 道验证题（85%），费用就成了决定因素。

| 训练方案 | 验证 AUC | 节省率 |
| :--- | ---: | ---: |
| 初始配置 | 0.720 | 24.9% |
| 学习率减半 | 0.730 | 22.1% |
| 改用四档标签 | 0.726 | 28.7% |

Agent 保留了使用四档标签的模型。只对这个版本做了一次测试，准确率为 69.3%，比全用 hy4 低 3 个百分点，答题费节省 24.4%。

如果按验证 AUC 选模型，胜出的是第一轮。它把 Flash 容易出错的题排得更靠前，同样答对 170 道题却多花了钱。

### 4.2 准确率要求变了，阈值怎么选

回到第 3 节的 `s-lora16`。模型保持不变，只调整验证集至少要答对多少道题。图 6 会找出符合要求的最低费用方案，并显示同一阈值在测试集上的结果。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><figcaption>图 6　拖动上方滑块调整验证集要求。点「播放」或拖动下方滑块浏览 219 个阈值。虚线是最低答对题数，蓝点是当前方案。测试集只用于查看结果。</figcaption></figure>

把最低要求从 170 道降到 166 道，选出的阈值从 0.192046 升到 0.212763。两种方案在测试集上恰好都答对 212 道，费用却从 12.20 元降到了 10.91 元。这个巧合只有看完测试结果才知道，选阈值时用的全是验证题。

最左边的点看起来贴着零。此时 200 道验证题全由 Flash 回答，答对 144 道，共花 **0.0267 元**。Flash 平均每题只输出 75 个 token，hy4 计入思考过程后平均输出 4,516 个。实验时每百万输出 token 的单价分别为 1 元和 9 元。

### 4.3 Flash 答对了，hy4 为什么没得分

在 300 道测试题中，有 26 道只有 Flash 首次作答得分。逐题检查[作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)，其中 12 道的 hy4 输出达到了 16,384 个 token 的上限。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 7　选择任意一格，比较两个模型在同一组题上的答题费。右上角是只有 Flash 得分的 26 道题。</figcaption></figure>

**没有写完答案。** 一道井字棋题问先手占据中心后获胜的概率。Flash 用 49 个 token 给出了题库接受的答案 0。hy4 用完了全部 16,384 个 token，仍未输出最终答案。现有记录只能说明它被截断了。

**答案格式影响判分。** 一道历史题要求回答美国宪法第十五修正案是否属于妇女参政运动的一部分。标准答案是 `No`。Flash 只写了 `No`，hy4 也以 `No` 开头，随后补充了解释。按这道题的短答案匹配规则，只有 Flash 得分。

这两道题都在路由器交给 Flash 的 88 道题里。相对全用 hy4，换模型让 6 道题由错变对，另有 11 道由对变错，合计少答对 5 道。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 8　每格代表一道改用 Flash 的题。切换到「最后 7 道」，可以看到最接近阈值的 7 道题中，有 5 道只有 hy4 得分。</figcaption></figure>

## 5. 总结

这次 AutoResearch 实验中，Agent 能从训练曲线发现过拟合，提出调整方案，比较验证结果，再按给定规则选出一个版本完成测试和部署。人需要事先说清楚，当准确率、排序能力和费用给出不同答案时，优先考虑哪一项。

还有一个问题值得继续试。图 7 中有 57 道题两个模型都没得分。即使路由器准确预测了 Flash 会错，换成 hy4 也没有多拿一分。下一轮实验可以直接训练路由器预测 **哪些题换成 hy4 能从错变对**，再用同样的答题预算比较两种训练目标。

[实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab)提供数据、训练配置、预测结果和评估脚本。想在 PenguinHarness 工作台上重训参考模型，可以按照[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-ZH-CN.pdf)操作。
