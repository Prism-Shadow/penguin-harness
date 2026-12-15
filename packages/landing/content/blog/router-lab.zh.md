---
title: "用 PenguinHarness 训练一个自动选择大模型的 0.8B 路由模型"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "在 PenguinHarness 桌面端用 800 道题微调 Qwen3.5-0.8B，让它在作答前选择模型。本文介绍难度标注、分流阈值的选择和 300 道测试题的逐题评估。"
---

本文介绍如何在 PenguinHarness 0.2.22 中使用 LlamaFactory 插件，将 Qwen3.5-0.8B 微调为一个能够自动选择答题模型的路由器。不同任务对大模型推理能力的要求存在较大差异。对于简单问题，轻量模型往往已经能够给出正确答案，而对于复杂问题，使用推理能力更强的模型则可能提高回答的准确率。本次实验采用 LoRA 微调，使路由模型能够根据输入问题的难度，在 hy4-flash（No-Think）和 hy4（默认思考模式）之间进行自动分流，探索在保持较高准确率的同时降低推理成本的可行性。下文依次介绍数据集的构建与标注、模型路由方法、PenguinHarness 桌面端的实验流程，以及实测结果与案例分析。

## 1. 数据集构建与难度标注

### 1.1 题目来源

Router Lab 从 6 个公开数据集中选取了 1,500 道题。每道题都有标准答案，可以按选项、数值或短答案自动判分。

| 数据来源 | 题数 | 占比 |
| :--- | ---: | ---: |
| SuperGPQA | 450 | 30% |
| WebInstruct | 345 | 23% |
| Big-Math | 300 | 20% |
| MMLU-Pro | 225 | 15% |
| MATH-500 | 150 | 10% |
| AIME 2025 | 30 | 2% |

### 1.2 用答错的次数标注难度

对每道题，hy4-flash 在关闭思考的模式下独立作答 3 次，hy4 使用默认思考模式作答 1 次。1,500 道题共得到 6,000 条作答记录。我们用 **hy4-flash 三次作答的错误比例**标注题目难度。

| 答错次数 | 难度标签 | 题库题数 | 测试题数 |
| ---: | ---: | ---: | ---: |
| 0 | 0.00 | 799 | 160 |
| 1 | 0.33 | 113 | 23 |
| 2 | 0.67 | 113 | 23 |
| 3 | 1.00 | 475 | 94 |

以 MATH-500 的一道训练题为例。已知 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1。hy4-flash 三次分别回答 47、37、37，只有第一次正确，所以这道题的标签是 2 ÷ 3 ≈ 0.67。

### 1.3 如何划分训练集、验证集和测试集

为了让测试集保留原题库中各类题目的比例，我们把 1,500 道题分成 40 组。分组依据有三个，分别是**题目来源、hy4-flash 答对的次数、hy4 是否答对**。

每组随机抽取约 20% 的题目。例如，MATH-500 中有 110 道题，hy4-flash 三次都答对，hy4 也答对了，这组就抽 22 道。各组名额先取整数，再按小数部分从大到小补足 300 道。

余下的 1,200 道题中，有 200 道题的 4 次作答全错，换模型也拿不到分。剔除这 200 道后，我们按题目来源和 hy4-flash 的答对次数分组，抽取 200 道做验证，剩下 800 道用于训练。

| 数据集 | 题数 | 用途 |
| :--- | ---: | :--- |
| 训练集 | 800 | 根据题面预测难度标签 |
| 验证集 | 200 | 选择检查点和分流阈值 |
| 测试集 | 300 | 比较各策略的准确率与费用 |

测试集在筛题前就已划定，因此保留了 50 道四次都答错的题。

## 2. 模型路由方法

### 2.1 从难度标签到分流决策

我们以 800 道题的题面为输入、难度标签为输出，对 Qwen3.5-0.8B 做监督微调。训练时冻结基座模型的权重，只更新 LoRA 参数。收到新题后，模型只读题面，分别计算生成四个标签的概率。

直接取概率最高的标签，只能得到四档难度。为了区分同一档内的题目，打分脚本先将四个概率归一化，再用它们对标签值加权求和。

**难度分 = 0.00 × P(0.00) + 0.33 × P(0.33) + 0.67 × P(0.67) + 1.00 × P(1.00)**

分数越高，hy4-flash 越可能答错。我们设一条分界线，称为**分流阈值**。难度分不超过阈值的题交给 hy4-flash，超过阈值的题交给 hy4。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 1　路由器根据题面打分，每道题只调用一个答题模型。</figcaption></figure>

### 2.2 如何选择检查点和分流阈值

训练时定期保存的模型版本叫作检查点。我们用 200 道验证题比较这些版本。理想情况下，hy4-flash 首次答错的题，难度分应该高于它首次答对的题。AUC 衡量的就是这种排序能力。我们选验证 AUC 最高的检查点，若有并列，选验证损失更低的一个。

用一道验证题来看看阈值怎样影响模型选择。

> 8 人围坐一桌，指定的 3 人要坐在一起。旋转后相同的坐法只算一种，共有多少种坐法？

路由器给这道题打了约 **0.18** 分。

- 阈值设为 **0.15**，难度分高于阈值，这道题交给 hy4。
- 阈值调到 **0.20**，难度分低于阈值，这道题改由 hy4-flash 回答。

阈值越高，交给 hy4-flash 的题越多。我们希望在控制准确率降幅的前提下，尽量降低总费用。

1. 和全用 hy4 相比，200 道验证题**最多允许少答对 2 道**，即准确率最多下降 1 个百分点。
2. 从 0 到 1，每隔 0.05 试一个阈值。为了比较得更细，我们还用验证题的实际难度分试了更多阈值。每次都统计 200 道题一共答对多少、花了多少钱。
3. 排除答对题数不够的方案，在剩下的方案中选**答题费最低**的一个。

### 2.3 为什么可以离线评估

回到圆桌排座题。查阅已保存的作答记录，两个模型第一次都答对了，答案都是 720。阈值从 0.15 调到 0.20，这道题仍得 1 分，计入的费用从 hy4 的约 0.013 元降到 hy4-flash 的约 0.00013 元。

这就是**离线评估**。路由器仍要读题打分。它选中哪个模型，评估程序就查那个模型已有的答案和费用。比较不同阈值时，无需重复调用答题模型。

标注时让 hy4-flash 答三次，是为了估计它的出错频率。实际使用时，一道题只会发给一个模型作答一次。评估统一取**第一次作答**，既符合实际调用方式，也能让各方案用同一批答案做比较。

固定阈值后，我们在 300 道测试题上比较全用 hy4-flash、全用 hy4 和按难度分流三种方案。节省率以全用 hy4 的答题费为基准，路由器自身的开销另计。

## 3. 在 PenguinHarness 桌面端复现实验

本节使用 NVIDIA 显卡训练路由器。[Router Lab 实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev)提供了训练数据、作答记录和评估脚本。整个过程都可以在 PenguinHarness 桌面端完成。

### 3.1 开始前的准备

- 准备一台**带 NVIDIA 显卡的 Linux 电脑**。本机没有合适的显卡，也可以通过 SSH 连接远程 Linux 服务器。建议显存至少 24 GB，磁盘剩余空间至少 45 GB。
- 在训练机上安装 **NVIDIA 驱动、Docker 和 NVIDIA Container Toolkit**，让训练容器能使用显卡。另外装好 `uv`，评估脚本会用它准备 Python 环境。
- 准备一个**大模型 API Key**，供 Agent 整理数据、配置训练和执行评估。微调本身在训练机的显卡上运行。

首次下载训练镜像和模型大约需要 30～60 分钟。环境就绪后，一次完整训练约需 10 分钟，评估还需几分钟。

### 3.2 安装桌面端并配置模型

[下载并安装 PenguinHarness 桌面端](https://penguin.ooo/download/)。首次启动时点「填写 API Key」，进入「模型库」。以 DeepSeek 为例，点右侧齿轮，打开「分组设置」，填入密钥并保存。将 Agent 的默认模型设为 V4.1 Flash。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-zh.webp" width="1440" height="911" style="aspect-ratio:1440/911" loading="lazy" alt="DeepSeek 分组设置中的 API Key 输入框和保存按钮" />

### 3.3 创建 Agent 并安装插件

使用远程显卡时，先确认本机可以通过 SSH 密钥免密登录服务器。在「机器管理」中点「添加机器」，选择「手动填写」，输入主机地址、用户名和端口，登录方式选「密钥」。等机器状态变为「运行中」。

在「智能体」中点「手动创建」，名称填 LlamaFactory Lab，ID 填 `lf_lab`。「位置」选刚添加的 `my-gpu-server`。使用本机显卡时，跳过 SSH 设置，位置选本机。

<div class="my-4 grid items-start gap-4 sm:grid-cols-[773fr_620fr]">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-zh.webp" width="773" height="1000" style="aspect-ratio:773/1000" loading="lazy" alt="添加机器时填写 SSH 主机地址、用户名、端口和密钥信息" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-zh.webp" width="620" height="1000" style="aspect-ratio:620/1000" loading="lazy" alt="创建 LlamaFactory Lab 时将运行位置选为 my-gpu-server" />
</div>

从 [LlamaFactory 插件发布页](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.5.0) 下载 `penguinharness-use-llamafactory-0.5.0.tgz`。在「插件」页右上角的「···」中选中训练机器，点「导入插件 → 文件」，选择下载好的安装包。点 LlamaFactory 的「安装」，将它添加给 LlamaFactory Lab。

<div class="mx-auto max-w-sm">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-zh.webp" width="896" height="716" style="aspect-ratio:896/716" loading="lazy" alt="服务器上的 LlamaFactory 0.4.0 已添加给 LlamaFactory Lab，可直接打开工作台" />
</div>

### 3.4 检查显卡和工作目录

在「应用中心」打开 LlamaFactory。远程部署时，从「远程机器应用」选择标有服务器名称的工作台。确认输入框下方列出了显卡、Docker 和训练镜像。缺少镜像时，点「让 AI 准备环境」。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-workbench-empty-zh.webp" width="1440" height="778" style="aspect-ratio:1440/778" loading="lazy" alt="新建训练页列出两张 RTX 5090、Docker 和 LlamaFactory 镜像" />

系统盘空间不足时，点右上角齿轮，选择数据盘上的文件夹，点「使用这个目录」。已有任务留在原目录，切回即可查看。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-work-folder-zh.webp" width="1330" height="940" style="aspect-ratio:1330/940" loading="lazy" alt="在工作目录设置中选择数据盘上的文件夹，可在下方切回用过的目录" />

### 3.5 生成并核对训练配置

在「新建训练」中发送下面的请求。示例使用第一张显卡（GPU 0）。若更换显卡或任务名，请同步修改第 3.8 节的评估请求。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="发给工作台的训练请求">从 https://github.com/Prism-Shadow/penguin-harness-llm-dev 的 router-lab-manual-v1.3.2 版本导入 router-lab/data/llamafactory 下的 router_train.json 和 router_val.json。按 router-lab/configs/train/sweep/s-lora16.yaml 的配置，用 router_train 对 Qwen/Qwen3.5-0.8B 做 LoRA 微调，验证集用 router_val。只用 GPU 0，任务名为 router-lora-1。请先列出训练配置，等我确认后再启动。</figure>

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-agent-working-zh.webp" width="1440" height="817" style="aspect-ratio:1440/817" loading="lazy" alt="在新建训练对话里提交 router-lora-1，Agent 正在检查数据文件并准备配置" />

Agent 会登记数据集并生成训练清单。逐项对照仓库的 `s-lora16` 配置，有差异时可以直接在清单中修改。

| 配置项 | 参考值 |
| :--- | :--- |
| 训练集 / 验证集 | router_train（800）/ router_val（200） |
| LoRA 作用范围 | 全部线性层 |
| 秩 / Alpha / Dropout | 16 / 32 / 0.05 |
| 学习率 / 训练轮数 | 1e-4 / 3 |
| 单卡批大小 / 梯度累积步数 | 2 / 8 |
| 截断长度 | 2,048 token |
| 验证与保存间隔 | 每 25 步 |

单卡每次更新用 2 × 8 = 16 道题，800 道题每轮更新 50 次，3 轮共 150 步。如果显存只有 16 GB，可将批大小调为 1，梯度累积步数调为 16，每次更新仍用 16 道题。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-zh.webp" width="882" height="1000" style="aspect-ratio:882/1000" loading="lazy" alt="router-lora-1 训练清单，已选 GPU 0、LoRA、3 轮、批大小 2 和梯度累积 8 步" />

### 3.6 启动训练

点「确认并开始训练」。清单变为只读后，点底部的「已开始训练 router-lora-1」进入任务页。关闭对话后，也可以从工作台左上角的「任务」找到这次训练。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-zh.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="训练清单底部出现已开始训练 router-lora-1 的链接" />

在「曲线」页，训练损失会先出现。第 25 步完成首次验证后，右侧才会显示验证损失。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-task-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="任务刚运行到第 25 步，训练损失已下降，右侧正在等待首次验证结果" />

### 3.7 排查报错，查看损失曲线

若训练失败，在任务页点「让 AI 看看」。图中将模板名误写成了 `qwen3_5x`。Agent 从日志中定位到错误，将模板改回 `qwen3_5`。核对修正后的清单，再点「确认并开始训练」。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-diagnose-zh.webp" width="1440" height="649" style="aspect-ratio:1440/649" loading="lazy" alt="任务日志提示找不到 qwen3_5x 模板，Agent 说明原因并列出修正后的配置" />

训练完成后打开「曲线」。图中训练损失在前 20 步下降最快，验证损失在第 75 步短暂回升，随后继续下降。如果训练损失持续下降、验证损失却连续上升，就要留意过拟合。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />

### 3.8 评估训练结果

给 LlamaFactory Lab 新建一个对话，工作区选空文件夹。**评估脚本只保留选中的检查点，会删除其余检查点。** 如需保留全部训练产物，请先备份任务输出目录。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="发给 Agent 的评估请求">请将 https://github.com/Prism-Shadow/penguin-harness-llm-dev 的 router-lab-manual-v1.3.2 版本下载到当前目录。找到工作台任务 router-lora-1 的训练输出，使用 GPU 0，按 router-lab/configs/train/sweep/s-lora16.yaml 的配置运行 router-lab/scripts/04_evaluate.sh。在 200 道验证题上选检查点和阈值，再评估全部 300 道测试题。与 router-lab/results/sweep.json 里的 s-lora16 并排比较，列出检查点、验证 AUC、阈值、准确率、答题费用和节省率，告诉我报告保存在哪里。</figure>

图中左列 `router-lora-1` 是本次工作台训练结果，右列 `s-lora16` 是仓库的参考结果。两次训练使用相同的配置，选出的检查点和阈值可能不同。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="工作台评估对照表，router-lora-1 的验证 AUC 为 0.6755，s-lora16 为 0.6880" />

### 3.9 比较不同学习率（可选）

在 `router-lora-1` 任务页点「RSI 自进化」，再点「开始」，让 Agent 只调整学习率，连续训练两轮。图中，原学习率 `1e-4` 的最低验证损失为 0.1659，另两轮 `2e-4` 和 `1.5e-4` 分别为 0.1664 和 0.1670，原配置表现最好。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台对比基线和两轮调参结果，原学习率 1e-4 的验证损失最低" />

如果新配置降低了验证损失，再按第 3.8 节评估一次，确认路由准确率和费用是否也有改善。

## 4. 实验结果

### 4.1 为什么把阈值定在 0.192046

以仓库中的 `s-lora16` 为例。训练共保存了 6 个检查点，其中第 125 步的验证 AUC 最高（0.688）。我们用这个版本的难度分来选阈值。

全用 hy4，200 道验证题能答对 172 道，花费 8.27 元。按第 2.2 节的规则，分流后**至少要答对 170 道**。

图 2 画出了 219 个候选阈值的结果。每个点对应一个阈值，越靠左费用越低，越靠上答对的题越多。**先排除虚线下方的点，再找剩下的点中最靠左的那个。** 它对应的阈值就是 0.192046。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>图 2　切换阈值，蓝点会标出对应的答题费和答对题数。虚线表示答对 170 道。</figcaption></figure>

在 **0.192046** 这一档，hy4-flash 回答 58 道，hy4 回答 142 道，合计答对 170 道，花费 6.43 元。再点 **0.20**，费用降到 6.08 元，但只答对 166 道。虽然多省了 0.35 元，答对题数却比最低要求少了 4 道。

### 4.2 两个模型各答对了哪些题

在 300 道测试题上，hy4 答对 217 道，hy4-flash 答对 182 道。逐题对照就能看出这 35 道的差距是怎么来的。61 道题只有 hy4 答对，另有 26 道只有 hy4-flash 答对。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 3　行表示 hy4-flash 的首次作答结果，列表示 hy4 的结果。选择任一格，比较同一组题上的答题费。</figcaption></figure>

看图 3 左上角的 **156 道题**。两个模型都答对了，hy4 花了 3.48 元，hy4-flash 只花了 0.03 元。如果能提前认出这些题，换用 hy4-flash 就能在保持得分的同时省下大部分答题费。

为什么费用相差这么大？按原始账单计算，300 道题全用 hy4 的费用约为全用 hy4-flash 的 345 倍。两种模型的单价和输出长度都有差别。

- 每百万个未缓存输入 token，hy4 收费 3 元，hy4-flash 收费 0.25 元。每百万个输出 token，分别收费 9 元和 1 元。
- 统计全部 1,500 道题的作答记录，计入思考过程后，hy4 平均每次输出 5,439 个 token，hy4-flash 平均输出 83 个。

### 4.3 分流后省了多少钱，少答对几道题

把阈值固定在 0.192046，路由器在 300 道测试题中挑出 88 道交给 hy4-flash，答对 67 道。其余 212 道交给 hy4，答对 145 道。两边合计答对 212 道，准确率为 70.7%。路由器在测试集上的 AUC 为 0.711。

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>图 4　三种策略使用同一批作答记录。分流比全用 hy4-flash 多答对 30 道，比全用 hy4 少花 2.56 元。</figcaption></figure>

与全用 hy4 相比，**答题费从 14.76 元降到 12.20 元，节省 17.4%，少答对 5 道题**。

换了模型的 88 道题占总题数的 29.3%，为什么只省了 17.4%？这 88 道题原本就比较便宜。用 hy4 回答它们一共花了 2.574 元，换成 hy4-flash 后花了 0.013 元。其余 212 道的费用没有变化。

### 4.4 换一种训练配置，结果会怎样

图 5 中的每个点代表一次训练。每次都在验证集上单独选阈值，再用同一批 300 道测试题评估。和图 2 一样，越靠左费用越低，越靠上答对的题越多。

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>图 5　14 组训练结果。点击散点或在菜单中选择配置，查看答对题数和答题费。</figcaption></figure>

从菜单中选出下面两组配置，与 `s-lora16` 对比。

- 全参数微调的 `base-1` 答对 216 道，花费 11.80 元，比参考模型多答对 4 道，少花 0.40 元。
- `b1-l64-lr5e5-e5` 也答对 212 道，花费 11.67 元。与全用 hy4 相比，节省率从参考模型的 17.4% 提高到 20.9%。

## 5. 分流案例分析

### 5.1 同样预测为 0.00，为什么选了不同的模型

如果只看概率最高的标签，300 道测试题里有 299 道都会被标为 0.00。图 6 中的两道数学题都属于这一档，但路由器对它们的判断有明显差别。

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-zh-title"><title id="router-lab-two-routes-zh-title">两道题在同一阈值下的分流结果</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">化简 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">难度分 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">求双曲线参数</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">难度分 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>化简 3/√27</li><li>难度分 0.074</li><li>hy4-flash</li><li>求双曲线参数</li><li>难度分 0.319</li><li>hy4</li></ol><figcaption>图 6　以 0.192046 为分界，根式题交给 hy4-flash，双曲线题交给 hy4。</figcaption></figure>

- **化简 3/√27**。路由器给标签 0.00 的概率是 88.1%。按四档概率加权，难度分为 0.074，低于阈值。这道题交给 hy4-flash，两个模型都能答对。
- **求双曲线参数**。标签 0.00 的概率只有 57.6%，其余三档的概率合起来占了四成多。加权后难度分升到 0.319，超过阈值。这道题交给 hy4，只有它答对了。

### 5.2 为什么分流后少答对 5 道题

只看换了模型的 88 道题。图 7 中有 61 道两个模型都答对，10 道都答错。换模型对这 71 道题的得分没有影响。

剩下 17 道里，有 11 道从答对变成答错，另有 6 道从答错变成答对。两者相抵，**合计少答对 5 道**。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 7　每格代表一道题，按难度分从低到高排列。切换到「最后 7 道」，查看最靠近阈值的题目。</figcaption></figure>

按难度分从低到高排列，前 81 道里，换模型后少答对和多答对的各有 6 道。点「最后 7 道」就能看到，最接近阈值的 7 道题里，有 5 道只有 hy4 答对，另 2 道得分不变。

其中一道年龄题的难度分是 0.188，略低于阈值，因此交给了 hy4-flash。正确答案是 10 岁，它三次分别回答 11、10、10。评估只计第一次，这道题就丢了 1 分。

这 5 道题让测试准确率下降了约 1.7 个百分点。第 2.2 节设定的 1 个百分点是选阈值时对验证集的要求。换一批新题，降幅可能更大。

### 5.3 哪类题省下的费用最多

图 8 中，交给 hy4-flash 最多的是 Big-Math，共 36 道，省了 0.36 元。WebInstruct 只换了 26 道，却省了 1.55 元，占总节省额的六成。

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 8　按题目来源比较分流前后的变化。正数表示比全用 hy4 多答对的题数，负数表示少答对的题数。</figcaption></figure>

换算到每道分流题，WebInstruct 平均省了约 0.06 元，Big-Math 约省 0.01 元。前者每道题省下的费用约是后者的 6 倍。

## 6. 讨论与局限

### 6.1 为什么关闭 hy4-flash 的思考模式

预实验用了 150 道题。两个模型都开启思考时，hy4-flash 首次作答的准确率为 88.0%，hy4 为 80.7%。我们特别关注 hy4-flash 三次里至少错一次、hy4 能答对的题。这样的题只有 5 道。

关闭思考后，hy4-flash 的首次准确率降至 64.0%，这样的题增加到 45 道。另有 81 道题，hy4-flash 三次都答对了。我们选用这组配置，便于观察路由器能否把 hy4-flash 经常答对的题和容易答错的题区分开。

预实验有 30 道题与测试集重合。我们没有在完整的 300 道测试题上评估开启思考的 hy4-flash，因此还无法判断它和分流方案哪个更划算。

### 6.2 为什么同样的配置，重训后省的钱变少了

同一套配置训练了三次。参考模型把 88 道题交给 hy4-flash，省了 17.4%。两次重训分别只交给它 66 道和 50 道，节省率降到了 10.5% 和 6.9%。

<figure class="post-figure" data-figure="training-runs" data-widget="router-lab-runs"><figcaption>图 9　三次训练使用相同的配置。蓝条表示交给 hy4-flash 的题目占比，绿条表示答题费节省率。</figcaption></figure>

每次重训后，题目的难度分和排序都会略有变化。假设一套方案在验证集上刚好答对 170 道，只要有一道从对变错，就达不到要求了。重新选阈值时，可能就要把更多题留给 hy4。

### 6.3 算上路由器的开销，还能省钱吗

参考模型每 300 道题省下 2.56 元，**平均每题约省 0.0085 元**。如果给每道题打分就要花 0.01 元，300 道题的路由费便是 3 元，已经超过省下的答题费。

在自己的业务上试用时，可以先让两个模型回答同一批有明确评分标准的问题，记录每题的对错和费用。选好阈值后，用另一批请求检查哪些答案由对变错，再把数据标注、训练和每次分流的开销都算进去，判断是否值得部署。
