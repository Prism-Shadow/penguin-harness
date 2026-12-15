---
title: "用 PenguinHarness 训练一个 0.8B 路由模型"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "在 Router Lab 实验中，我们用 800 道题训练路由模型，在 hy4-flash 和 hy4 之间逐题分流。本文介绍分流规则、工作台和命令行复现步骤，以及 300 道测试题上的费用与准确率。"
---

在 Router Lab 实验中，我们用 PenguinHarness 0.2.22 和 [LlamaFactory 插件 0.4.0](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) 对 Qwen3.5-0.8B 做了 LoRA 微调。训练好的小模型只读题目，估计 `hy4-flash` 答错这道题的可能性，再据此决定是否调用更贵的 `hy4`。本文介绍这套分流规则的设计、在工作台和命令行上复现实验的方法，以及我们在 300 道测试题上逐题核算的准确率和费用[^1]。

## 1. 为什么要训练路由模型

如果一道题直接回答就能答对，为它生成几千个思考 token 也不会多得分。我们想把这部分推理费省下来，同时把确实需要推理的题留给更强的模型。要做到这一点，得先弄清楚两个模型分别擅长答哪些题。

我们先用 150 道题做了预实验。两个模型都开启思考时，`hy4-flash` 的准确率为 88%，`hy4` 为 81%。关掉 `hy4-flash` 的思考后，它的准确率降到 64%，仍能答对大半题目。接下来的实验就采用这组配置，让 `hy4-flash` 直接作答，`hy4` 保留默认的思考模式[^2]。

在正式的 300 道测试题上，取每个模型第一次作答的结果，全用 `hy4-flash` 能答对 182 道，准确率为 60.7%，总费用为 0.04 元。全用 `hy4` 能答对 217 道，准确率提高到 72.3%，总费用也增加到 14.76 元[^3]。

按原始账单计算，`hy4` 的总费用约为 `hy4-flash` 的 345 倍。按[实验记录的价格](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab)，两者每百万个未缓存的输入 token 分别收取 3 元和 0.25 元，输出分别收取 9 元和 1 元。除了单价差异，`hy4` 还要为思考过程生成大量 token。它在整个题库上平均每次输出 5,439 个 token，`hy4-flash` 平均只输出 83 个。

再看多花的钱换来了哪些正确答案。把两份答卷按题号对齐，61 道题只有 `hy4` 答对，另有 26 道只有 `hy4-flash` 答对，两者相抵，`hy4` 多答对了 35 道。其余 213 道里，两个模型都答对的有 156 道，都答错的有 57 道。这些题无论交给谁，得分都一样[^4]。

等两个模型都答完再选，两笔费用就都已经产生了。因此我们把选择提前到答题之前，利用已有的作答记录训练一个只负责给题目打分的小模型。这个小模型就是路由器。它只看题面，分数越高，表示 `hy4-flash` 越可能出错，也就越有必要调用 `hy4`。

## 2. 实验设计与评估方法

### 训练数据和难度标签

题目来自 SuperGPQA、MMLU-Pro、MATH-500、AIME 2025、Big-Math 和 WebInstruct。我们从中选取了 1,500 道可以按规则判分的题，按选择题选项、数值或短答案核对正误。每道题由 `hy4-flash` 独立作答 3 次，`hy4` 作答 1 次。难度标签取 `hy4-flash` 答错的次数除以 3。比如 3 次里只答对 1 次，标签就记为 0.67。

我们先按题目来源和两个模型的作答情况分层抽出 300 道测试题。在剩余题目中，有 200 道是 `hy4-flash` 连错 3 次、`hy4` 也答错的。换模型无法改善这些题的结果，所以没有用它们训练或调整分流规则。测试集保留了这类题，以便评估两种模型都答不好的情况。

| 数据用途 | 题数 | 参与的实验环节 |
| :--- | ---: | :--- |
| 训练集 | 800 | 用题面和难度标签微调 Qwen3.5-0.8B |
| 验证集 | 200 | 选择训练检查点，确定分流阈值 |
| 测试集 | 300 | 固定路由器和阈值后，比较准确率与费用 |
| 未使用 | 200 | 两个模型的 4 次作答全部出错，且未被抽入测试集 |

### 从四档标签得到连续的难度分

用 LoRA 微调时，我们固定原模型的权重，只训练少量新增参数，让模型根据题面预测 `0.00`、`0.33`、`0.67`、`1.00` 四个标签。如果每次只取概率最高的标签，300 道测试题里有 299 道都会得到 `0.00`。靠这一个标签，很难再把题目按难度排出先后[^5]。

为保留其余三个标签的信息，打分脚本用教师强制（teacher forcing）分别计算四个候选标签的完整序列概率，在四个标签之间归一化，再以这些概率为权重计算难度的期望值。这样，同样最可能得到 `0.00` 的两道题，也可以得到不同的分数[^6]。

以 MATH-500 中的两道题为例。化简 3/√27 这道题，模型给 `0.00` 的概率为 88.1%，加权后的难度分为 0.074。另一道题要求根据两个焦点和距离差求双曲线参数，`0.00` 的概率只有 57.6%，难度分为 0.319。实际作答时，两个模型都答对了根式题，双曲线题只有 `hy4` 答对。

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-zh-title"><title id="router-lab-two-routes-zh-title">两道题在同一阈值下的分流结果</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">化简 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">难度分 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">求双曲线参数</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">难度分 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>化简 3/√27</li><li>难度分 0.074</li><li>hy4-flash</li><li>求双曲线参数</li><li>难度分 0.319</li><li>hy4</li></ol><figcaption>同一个路由器给两道题打分。分数越高，越倾向于让 hy4 作答。</figcaption></figure>

### 选择检查点和分流阈值

训练过程中每隔 25 步保存一次检查点。评估脚本先在 200 道验证题上给各个检查点打分，用 AUC 衡量它们区分 `hy4-flash` 首次答对和答错的题目的能力。具体来说，从答错和答对的题里各抽一道，路由器应当给答错的那道更高的分数。脚本保留验证 AUC 最高的检查点，AUC 相同才比较验证损失。参考训练共 150 步，最终选中第 125 步，验证 AUC 为 0.688[^7]。

接下来要确定难度分高到什么程度才调用 `hy4`。我们把高于阈值的题交给 `hy4`，其余交给 `hy4-flash`。在验证集上全用 `hy4`，能答对 172 道，花费 8.27 元。实验允许准确率最多下降 1 个百分点，换算到 200 道题，就是最多少答对 2 道。

我们把验证题的难度分和从 0 到 1 每隔 0.05 取的值合并去重，得到 219 个候选阈值。对每个阈值，按分流结果查出所选模型第一次作答的对错和费用，从至少答对 170 道的方案中选出总费用最低的一个。参考模型选出的阈值为 0.192046。按这个阈值，58 道题交给 `hy4-flash`，两档模型一共答对 170 道，花费 6.43 元。再提高到下一个候选值 0.192716，`hy4-flash` 多接了 1 道题，答对总数就降到了 169 道[^8]。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>切换上方的 5 个阈值，蓝点会在 219 个候选方案中标出当前选择。蓝色虚线是答对 170 题的达标线。</figcaption></figure>

## 3. 复现实验的步骤

手工复现这次微调，需要把训练集和验证集登记到 [LlamaFactory](https://github.com/hiyouga/LlamaFactory)，写好训练用的 YAML 文件，在终端跟踪日志，训练结束后再把输出目录传给评估脚本。使用 PenguinHarness 时，可以在对话里说明要用的数据、模型和训练参数，由 Agent 准备数据和配置。工作台会列出它准备提交的参数，确认之前可以逐项修改[^9]。

### 准备训练环境

训练在装有 NVIDIA 驱动、Docker、NVIDIA Container Toolkit 和 `uv` 的 Linux 主机上运行。建议准备至少 24 GB 显存和约 45 GB 可用磁盘。手册使用的是 32 GB 的 RTX 5090。首次下载镜像和模型约需 30 到 60 分钟，缓存就绪后，示例训练约用 6 分钟，评估约用 5 到 11 分钟。工作台和 CLI 中的 Agent 需要大模型 API Key，微调在本地或远程显卡上完成。如果只想核对文中的数据，可以直接在[复现指令](#router-lab-commands)里选「CPU 复算」，无需显卡和 API Key。

### 在桌面端配置模型

安装 [PenguinHarness 桌面端](https://penguin.ooo/download/)，在「模型库」中点 DeepSeek 右侧的齿轮，打开「分组设置」，填入 API Key 并保存。手册选用 DeepSeek V4.1 Flash 作为 Agent 的默认模型。它负责读写文件、提交训练任务和运行评估脚本，显卡上微调的模型仍是 Qwen3.5-0.8B。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-zh.webp" width="1440" height="911" loading="lazy" alt="DeepSeek 分组设置中的 API Key 输入框和保存按钮" />

### 选择训练机器，安装 LlamaFactory

如果显卡在远程服务器上，在「机器管理」中点「添加机器」，填写 SSH 地址、用户名和端口，选择登录方式。图中的 `my-gpu-server` 是给机器起的名字，主机地址请填自己的服务器地址。

等服务器显示「运行中」，在「智能体」里点「手动创建」，把「位置」设为刚才添加的机器。我们给 Agent 起名叫 LlamaFactory Lab，ID 填 `lf_lab`。如果用本机显卡，跳过添加机器这一步，创建 Agent 时直接选本机。

<div class="my-4 grid items-start gap-4 sm:grid-cols-2">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-zh.webp" width="773" height="1000" loading="lazy" alt="添加机器时填写 SSH 主机地址、用户名、端口和密钥信息" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-zh.webp" width="620" height="1000" loading="lazy" alt="创建 LlamaFactory Lab 时将运行位置选为 my-gpu-server" />
</div>

从 [LlamaFactory 0.4.0 发布页](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) 下载 `penguinharness-use-llamafactory-0.4.0.tgz`。在「插件」页右上角选中训练机器，点「导入插件」，上传这个文件，再把 LlamaFactory 安装到刚创建的 Agent。看到「已添加给 LlamaFactory Lab」后，点「打开」进入工作台。以后也可以从「应用中心」进入。

<div class="mx-auto max-w-sm">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-zh.webp" width="896" height="716" loading="lazy" alt="服务器上的 LlamaFactory 0.4.0 已添加给 LlamaFactory Lab，可直接打开工作台" />
</div>

### 生成并核对训练配置

在工作台点「新建训练」，复制下方「工作台」里的第一条指令，把 GPU 编号改成空闲显卡的编号。第二条指令留到训练结束后再用。

<figure id="router-lab-commands" class="post-figure scroll-mt-32" data-figure="reproduce" data-widget="router-lab-reproduce"><ol class="fig-steps"><li>工作台跑完整训练和评估，CLI 快测用 50 道题。也可用 CPU 复算或在 GPU 上运行训练脚本。</li></ol><figcaption>工作台和 CLI 通过 Agent 训练路由器。已有预测时可以在 CPU 上复算所有结果表，也可用 GPU 脚本独立完成训练和评估。</figcaption></figure>

收到请求后，Agent 会从实验仓库取回 `router_train.json` 和 `router_val.json`，在工作台登记数据集，然后按 `s-lora16` 配方生成训练清单[^10]。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-agent-working-zh.webp" width="1440" height="817" loading="lazy" alt="在新建训练对话里提交 router-lora-1，Agent 正在检查数据文件并准备配置" />

先核对数据集，训练用 800 道题，验证用另外 200 道。再检查 LoRA 秩 16、alpha 32、dropout 0.05 和学习率 `1e-4`。单卡每批处理 2 道题，累积 8 批更新一次参数，相当于每步用 16 道题。这样一轮正好 50 步，3 轮共 150 步。如果清单上的步数对不上，可以先检查显卡数量、批大小和梯度累积步数。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-zh.webp" width="882" height="1000" loading="lazy" alt="router-lora-1 训练清单，已选 GPU 0、LoRA、3 轮、批大小 2 和梯度累积 8 步" />

### 启动训练，查看损失曲线

点「确认并开始训练」，从返回的链接进入 `router-lora-1` 任务页。图中左侧已经画出了训练损失，右侧还没有数据。我们每 25 步才做一次验证，等第一次验证结束，右图就会出现第一个点。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-task-zh.webp" width="1440" height="688" loading="lazy" alt="任务刚运行到第 25 步，训练损失已下降，右侧正在等待首次验证结果" />

跑完 150 步，右图有了 6 个点。训练损失在前 20 步下降得最快，随后趋于平稳。验证损失在第 75 步略有回升，之后又降了下来。如果训练损失还在下降，验证损失却连续几次上升，就要留意过拟合。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />

如果任务刚启动就退出，可以在失败页点「让 AI 看看」。为了试试它能查出什么，我们把模板名故意写成了 `qwen3_5x`。Agent 从日志里找到了多余的 `x`，把模板改回 `qwen3_5`，保留原来的数据集和训练参数，重新列出清单供确认。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-diagnose-zh.webp" width="1440" height="649" loading="lazy" alt="任务日志提示找不到 qwen3_5x 模板，Agent 说明原因并列出修正后的配置" />

### 评估路由效果，再试两组学习率

训练结束后，用同一个 Agent 在空目录里新建对话，发送[工作台里的第二条指令](#router-lab-commands)。评估脚本会按验证 AUC 选择检查点，默认只保留选中的那份。需要比较其他检查点时，请先备份训练输出。

`router-lora-1` 是这次工作台重训的结果，`s-lora16` 是仓库里的参考结果。两次训练用的是同一份配方，前者选中第 150 步，在 300 道测试题中答对 216 道（72.0%），节省 6.9%。后者选中第 125 步，答对 212 道（70.7%），节省 17.4%。第 5 节会结合分流题数解释节省率的差异。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" loading="lazy" alt="工作台评估对照表，router-lora-1 的验证 AUC 为 0.6755，s-lora16 为 0.6880" />

在[这次工作台实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/a-retrain-compare.json)中，我们又在任务页点了「RSI 自进化」，让 Agent 只改学习率，试两轮。原来用 `1e-4` 时，最低验证损失为 0.1659。第一轮把学习率加倍到 `2e-4`，损失升到 0.1664。第二轮取中间值 `1.5e-4`，损失又升到 0.1670。两轮共用约 14 分钟，原来的学习率仍然最好。如果换一组参数能降低验证损失，还要再跑一次路由评估，看看准确率和费用有什么变化。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" loading="lazy" alt="工作台对比基线和两轮调参结果，原学习率 1e-4 的验证损失最低" />

### 在服务器上用 CLI 快测

通过 SSH 使用服务器时，可以在[复现指令](#router-lab-commands)里选「CLI 快测」。先配置模型并启动 `penguin server`，在另一个终端安装插件、创建 Agent、下载仓库，然后通过 `penguin chat` 发起 30 步训练，每 15 步验证并保存一次。训练结束后，在同一对话里指定 `TEST_SET=router_test_50`，评估从 300 道测试题中分层抽出的固定 50 题。

缓存就绪后，手册中的两次对话共用约 5 分钟。快测模型答对 37 道，准确率 74.0%，节省 11.0%。完整训练的参考模型在这 50 道题上答对 36 道，准确率 72.0%，节省 22.1%。两者的准确率只差一道题。我们用这 50 道题检查训练和评估能否跑通，下面的正式比较都用完整的 300 道题。

## 4. 测试结果与对照实验

### 88 道题换了模型之后

评估时，我们先固定检查点和阈值，逐题选择答题模型，再从已有记录中取出该模型首次作答的结果。这样比较不同路由器时，同一道题上的模型回答和计费记录保持一致。只想核对结果的读者可以在[复现指令](#router-lab-commands)里选「CPU 复算」，运行 `reproduce_tables.sh`，在 `router-lab/results/main.md` 中找到对应的结果[^11]。

参考路由器把 212 道题交给 `hy4`，另外 88 道交给 `hy4-flash`。两组共答对 212 道，准确率为 70.7%，答题费用为 12.20 元。与全用 `hy4` 相比，少答对 5 道，少花 2.56 元。

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-zh-title"><title id="router-lab-test-cost-zh-title">300 道测试题上三种策略的答对题数和答题费用</title><text class="fig-title" x="4" y="19" text-anchor="start">答题策略</text><text class="fig-title" x="115" y="19" text-anchor="start">答对题数 / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">答题费（元）</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.76</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">LoRA 分流</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.20</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.04</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>答题策略</li><li>答对题数 / 300</li><li>答题费（元）</li><li>hy4</li><li>217   (72.3%)</li><li>14.76</li><li>LoRA 分流</li><li>212   (70.7%)</li><li>12.20</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.04</li></ol><figcaption>分流比全用 hy4-flash 多答对 30 道，比全用 hy4 少答对 5 道，少花 2.56 元。</figcaption></figure>

逐题查看换了模型的 88 道题，其中 61 道两个模型都答对，10 道都答错。影响总分的是另外 17 道题。换成 `hy4-flash` 后，11 道由对变错，6 道由错变对，合计少答对 5 道。用 5 除以 300，准确率降幅约为 1.7 个百分点，超过了验证时的 1 个百分点。这个限制只参与了阈值选择，换到新题上仍然可能超出。

这 88 道题占测试集的 29.3%，节省率却只有 17.4%。原因在于模型按 token 计费，每道题的开销不同。按实际用量算，这批题原本只花了 2.574 元，换成 `hy4-flash` 后花了 0.013 元。把省下的 2.56 元除以原来 300 道题的总费用 14.76 元，就得到了这次分流的节省率。

### 微调方法与训练目标的对照

[实验仓库](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab) 共记录了 14 组训练。除直接预测四档标签（`strings`）外，还试过预测答错次数（`count`），以及判断是否至少答错一次或两次（`binary`）。下表选取手册配方、全参数微调对照和验证 AUC 最高的配方。每组都在验证集上独立选阈值，节省率以全用 `hy4` 为基准[^12]。

| 策略 | 准确率 | 测试 AUC | 答题费（元） | 节省率 |
| :--- | ---: | ---: | ---: | ---: |
| 全用 hy4-flash | 60.7% | — | 0.04 | 99.7% |
| 全用 hy4 | 72.3% | — | 14.76 | — |
| **s-lora16** | **70.7%** | **0.711** | **12.20** | **17.4%** |
| base-1 | 72.0% | 0.699 | 11.80 | 20.1% |
| b1-l64-lr5e5-e5 | 70.7% | 0.705 | 11.67 | 20.9% |
| Oracle（已知首次对错） | 81.0% | — | 8.47 | 42.6% |
| Ceiling（已知难度标签） | 75.3% | 0.990 | 6.91 | 53.2% |

全参数微调的 `base-1` 比 `s-lora16` 多答对 4 道，答题费也少了 0.40 元。14 组里验证 AUC 最高的是 `b1-l64-lr5e5-e5`，它预测 `hy4-flash` 是否至少错一次，LoRA 秩为 64，训练 5 轮。它的验证 AUC 达到 0.741，测试准确率和 `s-lora16` 一样，节省率则提高到了 20.9%。AUC 衡量的是整批题的难度排序，最终费用还取决于阈值附近具体有哪些题换了模型。

表中最后两行用到了答题后才能得到的信息。Oracle 预先知道 `hy4-flash` 第一次能否答对，只把它会答错的题交给 `hy4`。Ceiling 直接把 3 次作答得到的真实难度标签当成分数，再按验证集规则选阈值。两者供离线对照，实际收到新题时拿不到这些信息。

## 5. 重训结果与实际使用成本

同一份数据和同一个 `s-lora16` 配方，分别用服务器脚本和桌面工作台重新训练后，得到的节省率有明显差别。下表列出[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)中的三次记录[^13]。

| 训练记录 | 验证 AUC | 交给 hy4 的题数 | 测试准确率 | 节省率 |
| :--- | ---: | ---: | ---: | ---: |
| 仓库参考结果 | 0.688 | 212 | 70.7% | 17.4% |
| 服务器脚本重训 | 0.679 | 234 | 71.7% | 10.5% |
| 工作台重训 | 0.676 | 250 | 72.0% | 6.9% |

在 200 道验证题上，多错一道题就会让准确率下降 0.5 个百分点。前面选阈值时，参考模型刚好答对 170 道。如果重训后有几道题在难度排序中的位置发生变化，原本达标的分流方案就可能被淘汰。这两次重训都把更多题交给了 `hy4`，测试准确率略有提高，相应地，节省的费用也少了。

把实验换成自己的业务数据时，可以先让两个模型回答同一批有明确验收标准的请求，逐条找出只有强模型能做对的部分。再把样本分成训练、验证和测试三组，按实际能接受的错误率确定阈值。对于人工复核代价高的任务，还要把分流后新增的错误单独拿出来看。

本文的费用只包含答题模型的推理费。以参考训练为例，每 300 道题省下 2.56 元，平均每道题约 0.0085 元。即使可以接受少答对 5 道题，分摊到每道题上的数据标注、训练和路由推理成本也要低于这个数，使用路由器才会降低总成本。

[^1]: [Router Lab v1.3 实验手册与数据](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [题库来源与难度标注（data/README.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^3]: [测试集策略对比（main.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^4]: [两个模型的逐题作答记录（outcomes_test.jsonl）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^5]: [逐题难度预测（s-lora16.jsonl）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^6]: [难度打分脚本（score.py）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^7]: [检查点筛选与评估脚本（04_evaluate.sh）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [219 个候选阈值的验证结果（s-lora16.val.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^9]: [工作台与命令行操作指南（manual/README.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/README.md)
[^10]: [LoRA 训练配置（s-lora16.yaml）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^11]: [用 CPU 复算结果（reproduce_tables.sh）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/reproduce_tables.sh)
[^12]: [各次训练的验证 AUC（sweep.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^13]: [三次训练的分流对比（your-run.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
