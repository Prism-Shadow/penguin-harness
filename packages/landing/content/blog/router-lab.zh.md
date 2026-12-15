---
title: "用 PenguinHarness 训练一个自动选择大模型的 0.8B 路由模型"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "在 PenguinHarness 桌面端用 800 道题微调 Qwen3.5-0.8B，让它在作答前选择模型。本文介绍难度标注、分流阈值的选择和 300 道测试题的逐题评估。"
---

本文介绍如何在 PenguinHarness 0.2.22 中使用 [LlamaFactory 插件](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.5.0)，将 Qwen3.5-0.8B 微调为一个能够自动选择答题模型的路由器。不同任务对大模型推理能力的要求存在较大差异。对于简单问题，轻量模型往往已经能够给出正确答案，而对于复杂问题，使用推理能力更强的模型则可能提高回答的准确率。本次实验采用 LoRA 微调，使路由模型能够根据输入问题的难度，在 hy4-flash（No-Think）和 hy4（High）之间进行自动分流，探索在保持较高准确率的同时降低推理成本的可行性。下文依次介绍数据集的构建与标注、模型路由方法、PenguinHarness 桌面端的实验流程，以及实测结果与案例分析。

## 1. 数据集构建与难度标注

### 1.1 题目来源

[Router Lab](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab) 从 6 个公开数据集中选取了 1,500 道题。每道题都有标准答案，可以按选项、数值或短答案自动判分[^1]。

| 数据来源 | 题数 | 占比 |
| :--- | ---: | ---: |
| SuperGPQA | 450 | 30% |
| WebInstruct | 345 | 23% |
| Big-Math | 300 | 20% |
| MMLU-Pro | 225 | 15% |
| MATH-500 | 150 | 10% |
| AIME 2025 | 30 | 2% |

### 1.2 用答错的次数标注难度

对每道题，hy4-flash 在关闭思考的模式下独立作答 3 次，hy4 使用默认思考模式作答 1 次。1,500 道题共得到 6,000 条作答记录[^2]。我们用 **hy4-flash 三次作答的错误比例**标注题目难度。

| 答错次数 | 难度标签 | 题数 |
| ---: | ---: | ---: |
| 0 | 0.00 | 799 |
| 1 | 0.33 | 113 |
| 2 | 0.67 | 113 |
| 3 | 1.00 | 475 |

以 MATH-500 的一道训练题为例。已知 a ★ b = 9a + 2b − ab + 5，求 5 ★ 1。hy4-flash 三次分别回答 47、37、37，只有第一次正确，所以这道题的标签是 2 ÷ 3 ≈ 0.67[^3]。

### 1.3 划分训练集、验证集和测试集

先按题目来源和两个模型的作答情况分层抽取 300 道测试题。剩余 1,200 道题中，有 200 道的 4 次作答全部出错，换模型也无法得分。排除这 200 道后，将其余 1,000 道按 8∶2 分成训练集和验证集。

| 数据集 | 题数 | 用途 |
| :--- | ---: | :--- |
| 训练集 | 800 | 根据题面预测难度标签 |
| 验证集 | 200 | 选择检查点和分流阈值 |
| 测试集 | 300 | 比较各策略的准确率与费用 |

测试集保留了 50 道四次均答错的题，验证集中没有这类题。

## 2. 模型路由方法

### 2.1 从难度标签到分流决策

我们以 800 道题的题面为输入、难度标签为输出，对 Qwen3.5-0.8B 做监督微调。训练时冻结基座模型的权重，只更新 LoRA 参数。收到新题后，模型只读题面，分别计算生成四个标签的概率。

直接取概率最高的标签，只能得到四档难度。为了区分同一档内的题目，打分脚本先将四个概率归一化，再用它们对标签值加权求和[^4]。

**难度分 = 0.00 × P(0.00) + 0.33 × P(0.33) + 0.67 × P(0.67) + 1.00 × P(1.00)**

难度分不超过阈值时，由 hy4-flash 作答。超过阈值时，由 hy4 作答。阈值越高，交给 hy4-flash 的题就越多。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 1　路由器根据题面打分，每道题只调用一个答题模型。</figcaption></figure>

### 2.2 在验证集上选择检查点和阈值

**选择检查点。** 从 hy4-flash 首次答错和答对的题目中各抽一道，路由器应当给答错的那道更高的分数。我们用 AUC 衡量这种排序能力，保留验证集 AUC 最高的检查点。若 AUC 相同，选验证损失更低的一个[^5]。

**确定阈值。** 验证集共 200 道题。我们允许分流后的准确率比全用 hy4 最多低 1 个百分点，即最多少答对 2 道。将验证题的难度分与 0 到 1 之间每隔 0.05 取的值合并去重，逐一计算各阈值下的答对题数和答题费，选出达标方案中费用最低的阈值。

### 2.3 离线评估

固定检查点和阈值后，在 300 道测试题上比较全用 hy4-flash、全用 hy4 和路由分流三种策略。评估程序按题号读取所选模型的**首次作答**，累计答对题数和费用，无需重新调用答题模型。例如，若按这条规则给第 1.2 节的训练样本计分，hy4-flash 能得 1 分，尽管它的难度标签是 0.67。

节省率以全用 hy4 的答题费为基准。路由器自身的训练和推理成本在第 6 节单独讨论。

## 3. 在 PenguinHarness 桌面端复现实验

以下步骤对应 [Router Lab 实验手册 v1.3.2 中文版](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/download/router-lab-manual-v1.3.2/Router-Lab-Manual-ZH-CN.pdf)第 8～24 页。数据和答题记录已经公开，只需在工作台训练路由器，再让 Agent 评估训练结果。

### 3.1 准备训练环境

准备一台安装了 NVIDIA 驱动、Docker、NVIDIA Container Toolkit 和 `uv` 的 Linux 主机，建议至少有 24 GB 显存和 45 GB 可用磁盘。首次下载镜像和模型约需 30～60 分钟。手册使用一张 32 GB 的 RTX 5090，训练约 6 分钟，评估约 5 分钟。

### 3.2 安装桌面端并配置模型

[下载并安装 PenguinHarness 桌面端](https://penguin.ooo/download/)。首次启动时点「填写 API Key」，进入「模型库」。以 DeepSeek 为例，点右侧齿轮，打开「分组设置」，填入密钥并保存。将 Agent 的默认模型设为 V4.1 Flash。

Agent 用这个模型准备数据、提交任务和执行评估。Qwen3.5-0.8B 的微调在显卡上完成。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-zh.webp" width="1440" height="911" style="aspect-ratio:1440/911" loading="lazy" alt="DeepSeek 分组设置中的 API Key 输入框和保存按钮" />

### 3.3 创建 Agent 并安装插件

使用远程显卡时，先确认本机可以通过 SSH 密钥免密登录服务器。在「机器管理」中点「添加机器」，选择「手动填写」，输入主机地址、用户名和端口，登录方式选「密钥」。等机器状态变为「运行中」。

在「智能体」中点「手动创建」，名称填 LlamaFactory Lab，ID 填 `lf_lab`。「位置」选刚添加的 `my-gpu-server`。使用本机显卡时，跳过 SSH 设置，位置选本机。

<div class="my-4 grid items-start gap-4 sm:grid-cols-[773fr_620fr]">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-zh.webp" width="773" height="1000" style="aspect-ratio:773/1000" loading="lazy" alt="添加机器时填写 SSH 主机地址、用户名、端口和密钥信息" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-zh.webp" width="620" height="1000" style="aspect-ratio:620/1000" loading="lazy" alt="创建 LlamaFactory Lab 时将运行位置选为 my-gpu-server" />
</div>

从 [LlamaFactory 插件发布页](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.5.0) 下载 `penguinharness-use-llamafactory-0.5.0.tgz`。在「插件」页右上角的「···」中选中训练机器，点「导入插件 → 文件」，选择下载好的安装包。点 LlamaFactory 的「安装」，将它添加给 LlamaFactory Lab。

手册截图显示 0.4.0。0.5.0 新增了昇腾 NPU 支持，NVIDIA 显卡的操作步骤不变。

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

Agent 会登记数据集并生成训练清单。逐项对照仓库的 `s-lora16` 配置[^6]，有差异时可以直接在清单中修改。

| 配置项 | 参考值 |
| :--- | :--- |
| 训练集 / 验证集 | router_train（800）/ router_val（200） |
| LoRA 作用范围 | 全部线性层 |
| 秩 / Alpha / Dropout | 16 / 32 / 0.05 |
| 学习率 / 训练轮数 | 1e-4 / 3 |
| 单卡批大小 / 梯度累积步数 | 2 / 8 |
| 截断长度 | 2,048 token |
| 验证与保存间隔 | 每 25 步 |

单卡每次更新用 2 × 8 = 16 道题，800 道题每轮更新 50 次，3 轮共 150 步。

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

在 `router-lora-1` 任务页点「RSI 自进化」，再点「开始」，让 Agent 只调整学习率，连续训练两轮。中文手册中，原学习率 `1e-4` 的最低验证损失为 0.1659，另两轮 `2e-4` 和 `1.5e-4` 分别为 0.1664 和 0.1670，原配置表现最好。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台对比基线和两轮调参结果，原学习率 1e-4 的验证损失最低" />

如果新配置降低了验证损失，再按第 3.8 节评估一次，确认路由准确率和费用是否也有改善。

## 4. 实验结果

### 4.1 验证集上如何选出 0.192046

以下分析采用仓库发布的 `s-lora16` 参考结果。6 个检查点中，第 125 步的验证 AUC 最高，为 0.688。验证集上全用 hy4 能答对 172 道，花费 8.27 元。允许最多少答对 2 道，分流后就要至少答对 170 道。

219 个候选阈值中，满足这一条件且费用最低的是 **0.192046**。此时 hy4-flash 回答 58 道，hy4 回答 142 道，共答对 170 道，花费 6.43 元。阈值提高到下一个候选值 0.192716 后，费用降至 6.30 元，答对题数也降至 169 道[^7]。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>图 2　每个点代表一种分流方案。虚线表示至少答对 170 道题，切换阈值可查看费用和答对题数的变化。</figcaption></figure>

### 4.2 两个模型分别答对了哪些题

在同一批 300 道测试题上，hy4-flash 答对 182 道，hy4 答对 217 道。逐题核对后可以看到，只有 hy4 答对的有 61 道，只有 hy4-flash 答对的也有 26 道，两者相抵才是 35 道的差距[^8]。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 3　行表示 hy4-flash 的首次作答结果，列表示 hy4 的结果。选择任一格，比较同一组题上的答题费。</figcaption></figure>

两个模型都答对的 156 道题，hy4-flash 只花了 0.03 元，hy4 花了 3.48 元。还有 57 道题两个模型都答错，hy4 在这部分花了 5.59 元。

按 300 道题未取整的账单计算，hy4 的总费用约为 hy4-flash 的 345 倍。按每百万 token 计，二者的未缓存输入单价分别为 3 元和 0.25 元，输出单价分别为 9 元和 1 元。统计[全部 1,500 道题的作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/stats.json)，计入思考过程后，hy4 每次平均输出 5,439 个 token，hy4-flash 仅 83 个。

### 4.3 分流后的准确率与答题费用

参考模型的测试 AUC 为 0.711。按验证集选定的阈值，路由器将 88 道题交给 hy4-flash，其余 212 道交给 hy4。两个模型合计答对 212 道，准确率为 70.7%。相比全用 hy4，**答题费从 14.76 元降至 12.20 元，节省 17.4%，少答对 5 道题**[^9]。

<figure class="post-figure" data-figure="test-cost" data-widget="router-lab-test-cost"><figcaption>图 4　三种策略使用同一批作答记录。分流比全用 hy4-flash 多答对 30 道，比全用 hy4 少花 2.56 元。</figcaption></figure>

分流比例为 29.3%，高于费用节省率。原因在于这 88 道题用 hy4 作答时，平均每题只花 0.029 元，低于全部测试题的平均费用 0.049 元。换成 hy4-flash 后，这部分费用从 2.574 元降至 0.013 元。

### 4.4 14 组训练结果对比

仓库还对比了不同的微调方式、训练目标和超参数。每组训练都在验证集上单独选阈值，再用同一批测试题评估[^10]。

<figure class="post-figure" data-figure="run-tradeoffs" data-widget="router-lab-run-tradeoffs"><figcaption>图 5　每个点代表一次训练。越靠左，答题费越低，越靠上，答对的题越多。可选择训练配置查看具体数值。</figcaption></figure>

全参数微调的 `base-1` 比 `s-lora16` 多答对 4 道，费用还低了 0.40 元。验证 AUC 最高的是 `b1-l64-lr5e5-e5`（0.741），它预测 hy4-flash 三次作答中是否至少错一次。它和参考模型都答对了 212 道题，节省率分别为 20.9% 和 17.4%。

[完整对照表](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/main.md)还列出两种需要事先知道作答结果的策略。Oracle 预先知道 hy4-flash 第一次能否答对，准确率为 81.0%。Ceiling 直接用三次作答的真实错误比例打分，准确率为 75.3%。两者仅供离线比较。

## 5. 分流案例分析

### 5.1 同一档标签，两种分流结果

如果只取概率最高的标签，300 道测试题中有 299 道都会被标为 0.00。图 6 中的两道 MATH-500 题就是例子[^11]。

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-zh-title"><title id="router-lab-two-routes-zh-title">两道题在同一阈值下的分流结果</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">化简 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">难度分 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">求双曲线参数</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">难度分 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>化简 3/√27</li><li>难度分 0.074</li><li>hy4-flash</li><li>求双曲线参数</li><li>难度分 0.319</li><li>hy4</li></ol><figcaption>图 6　以 0.192046 为分界，根式题交给 hy4-flash，双曲线题交给 hy4。</figcaption></figure>

化简 3/√27 这道题，模型给 0.00 的概率为 88.1%，加权后的难度分为 0.074。根据焦点和距离差求双曲线参数这道题，0.00 的概率为 57.6%，难度分为 0.319。两个模型都答对了根式题，双曲线题只有 hy4 答对。

### 5.2 少答对的 5 道题出在哪里

分给 hy4-flash 的 88 道题中，有 61 道两个模型都答对，10 道都答错，分别省了 0.97 元和 0.63 元。其余 17 道改变了总分，11 道由对变错，6 道由错变对。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 7　每格代表一道题，按难度分从低到高排列。切换到「最后 7 道」，查看最靠近阈值的题目。</figcaption></figure>

按难度分排序，前 81 道中得失各 6 道。最后 7 道的分数介于 0.186908 和 0.191345 之间，其中 5 道只有 hy4 答对，其余 2 道换模型前后得分相同。

其中一道 Big-Math 题给出极坐标 A(2, π/3) 和 B(5, 5π/6)，求三角形 AOB 的面积。两条边的夹角为 π/2，面积为 2 × 5 ÷ 2 = 5。路由器给了 0.186908 分，hy4-flash 第一次回答 5√3/2，后两次也答错了。

另一道年龄题得了 0.188166 分，正确答案是 10 岁。hy4-flash 依次回答 11、10、10，唯一一次答错恰好发生在计分的第一次。这也说明，三次作答的错误比例无法完全预测某一次作答的结果。

验证集上允许的 1 个百分点降幅，到了测试集上扩大为约 1.7 个百分点。看过测试答案再下调阈值，会把测试集也用来调参。因此我们仍报告阈值 0.192046 下的成绩。

### 5.3 哪些题目省下的费用最多

<figure class="post-figure" data-figure="source-savings" data-widget="router-lab-source-savings"><figcaption>图 8　按题目来源统计交给 hy4-flash 的题数、节省的费用和答对题数的净变化，均与全用 hy4 比较。</figcaption></figure>

Big-Math 分流最多，共 36 道，省下 0.36 元。WebInstruct 只分流了 26 道，却省下 1.55 元，约占总节省额的 60%。评估分流收益时，除了看有多少请求换了模型，还要看这些请求原本消耗了多少 token。

## 6. 讨论与局限

### 6.1 为什么关闭 hy4-flash 的思考模式

我们先在 150 道题上做了预实验。两个模型都开启思考时，hy4-flash 的首次准确率为 88.0%，hy4 为 80.7%。只有 5 道题满足「hy4-flash 三次中至少错一次、hy4 答对」。关闭 hy4-flash 的思考后，它的首次准确率降至 64.0%，这类题增加到 45 道，同时仍有 81 道题三次全对[^12]。

这组配置便于研究路由器能否区分两类题。预实验中有 30 道题也出现在测试集里。开启思考的 hy4-flash 未在完整的 300 道题上评估，现有数据无法判断它与分流方案谁更划算。

### 6.2 同一配置重训，节省率为何不同

<figure class="post-figure" data-figure="training-runs" data-widget="router-lab-runs"><figcaption>图 9　参考模型与中文手册中的两次重训。蓝条为交给 hy4-flash 的题目占比，绿条为答题费节省率。</figcaption></figure>

参考模型、服务器重训和工作台重训分别将 88、66 和 50 道题交给 hy4-flash，节省率依次为 17.4%、10.5% 和 6.9%[^13]。在 200 道验证题上，多错一道就会让准确率下降 0.5 个百分点。重训后，阈值附近几道题的排序稍有变化，就可能让原本达标的方案落选。

### 6.3 路由器本身能花多少钱

本次参考实验每 300 道题省下 2.56 元，平均每题约 **0.0085 元**。即使业务能接受少答对 5 道题，平均每次请求分摊的数据标注、训练和路由推理成本也要低于这个数，分流才会降低总成本。

换用自己的业务数据时，可以先让两个模型回答同一批有明确验收标准的请求，记录每条请求的对错和费用。再按业务能接受的错误率选阈值，并单独检查换模型后由对变错的案例。

[^1]: [数据来源、标注与分层抽样](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/README.md)

[^2]: [答题模型的实际调用参数](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answer.json)

[^3]: [逐题作答与费用记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/answers.jsonl)

[^4]: [标签概率与难度分计算](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/tools/score.py)

[^5]: [验证集选点与评估流程](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/scripts/04_evaluate.sh)

[^6]: [参考训练配置 s-lora16](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/configs/train/sweep/s-lora16.yaml)

[^7]: [验证集的 219 个候选阈值](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.val.json)

[^8]: [300 道测试题的首次作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/data/outcomes_test.jsonl)

[^9]: [三种策略的测试指标](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/metrics/s-lora16.test.json)

[^10]: [14 组训练的参数与结果](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/sweep.json)

[^11]: [参考模型逐题打分](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/results/predictions/s-lora16/s-lora16.jsonl)

[^12]: [150 道题的配置预实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3.2/router-lab/results/pilots)

[^13]: [中文手册的三次训练对照](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3.2/router-lab/manual/src/slides/zh-CN/your-run.json)
