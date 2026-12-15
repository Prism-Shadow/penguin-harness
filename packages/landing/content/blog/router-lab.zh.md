---
title: "用 PenguinHarness 训练一个自动选择大模型的 0.8B 路由模型"
date: 2026-12-14
category: practice
author: "Zhihao Liu (Prism Shadow AI)"
excerpt: "在两个模型都答对的 156 道题上，它们分别花了 0.03 元和 3.48 元。我们在 PenguinHarness 桌面端微调 Qwen3.5-0.8B，尝试在作答前判断哪些题可以交给便宜的模型。"
---

我们让 `hy4-flash` 和 `hy4` 做了同一套 300 道题。两份答卷里，有 156 道题两个模型都答对了。单算这 156 道题，直接作答的 `hy4-flash` 一共花了 0.03 元，开启思考的 `hy4` 花了 3.48 元。能不能在看到答案之前就认出这类题，把它们交给更便宜的模型？

在 [Router Lab](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab) 里，我们通过 PenguinHarness 0.2.22 的 [LlamaFactory 插件](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0)对 Qwen3.5-0.8B 做了 LoRA 微调，训练数据来自 800 道题的历史作答记录。微调后的小模型充当路由器。每来一道新题，它只读题面，估计 `hy4-flash` 有多大可能答错，再据此决定让谁来答[^1]。

300 道测试题中，路由器把 88 道交给了 `hy4-flash`，其余 212 道交给 `hy4`。按两份答卷上的实际用量计费，分流比全用 `hy4` 少花了 2.56 元，节省了 17.4% 的答题费。代价是少答对 5 道题，准确率下降约 1.7 个百分点。

下文先对照两份答卷，看看哪些题值得分流，再介绍如何标注难度、确定分流阈值。第 3 节通过桌面工作台里的两次对话演示训练和评估过程。最后，我们回到这 88 道题，逐题核算省下的费用和得分的变化。

## 1. 实验动机

实验选用 `hy4` 系列的两档配置。`hy4-flash` 关闭思考，直接生成答案。`hy4` 保留默认的思考模式，先推理再作答。下表列出两者在同一批测试题上首次作答的结果[^2]。

| 模型 | 答对题数 | 准确率 | 费用（元） |
| :--- | ---: | ---: | ---: |
| hy4-flash | 182 | 60.7% | 0.04 |
| hy4 | 217 | 72.3% | 14.76 |

全部用 `hy4` 多答对了 35 道题。按未取整的原始账单计算，`hy4` 的总费用约为 `hy4-flash` 的 345 倍。

一部分差距来自[模型单价](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab)。每百万个未缓存的输入 token，`hy4` 收费 3 元，`hy4-flash` 收费 0.25 元。每百万个输出 token，两者分别收费 9 元和 1 元。另一部分差距来自回答的长度。统计[整个 1,500 题题库的作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/stats.json)，算上思考过程，`hy4` 每次平均输出 5,439 个 token，直接作答的 `hy4-flash` 平均只输出 83 个。

多答对的 35 道题是两份答卷的净差。把每道题的对错放在一起看，图 1 中有 61 道题只有 `hy4` 答对，也有 26 道只有 `hy4-flash` 答对[^3]。

<figure class="post-figure" data-figure="answer-pairs" data-widget="router-lab-comparison"><figcaption>图 1　行表示 hy4-flash 的作答结果，列表示 hy4 的作答结果。选择任一格，可以比较两个模型在同一组题上的答题费。</figcaption></figure>

左上角的 156 道题就是开头那笔账的来源。在这批题上，改用 `hy4-flash` 可以省钱，也不会少答对一道题。但想在新题上做出同样的选择，就不能等两个模型交卷后再判断。那时两笔费用都已经产生了。

选模型这一步本身也要花钱。如果先把题解一遍才能判断难度，光是做这个判断就可能花掉省下来的答题费。于是我们试着把任务交给一个 0.8B 的小模型，让它只读题面，给出一个难度分。`hy4-flash` 越容易出错，分数就应该越高。我们按图 2 的规则分流，第 6 节再算这一步最多能花多少钱。

<figure class="post-figure" data-figure="routing-flow" data-widget="router-lab-flow"><figcaption>图 2　一道新题只走其中一条路径。难度分不超过阈值时交给 hy4-flash，超过阈值时交给 hy4。</figcaption></figure>

## 2. 数据准备与实验方法

### 2.1 模型配置与预实验

为什么关掉 `hy4-flash` 的思考模式？正式训练前，我们在同一批 150 道题上试了几组配置。两个模型都开启思考时，`hy4-flash` 首次作答的准确率为 88.0%，`hy4` 为 80.7%。单看这个结果，很难看出多花钱调用 `hy4` 有什么好处。

我们让 `hy4-flash` 对每道题独立作答 3 次，再数一数有多少道题 `hy4-flash` 至少答错 1 次，`hy4` 却能答对。两边都开启思考时，只有 5 道题符合条件。关闭 `hy4-flash` 的思考后，它的首次作答准确率降至 64.0%，符合条件的题增加到 45 道。同时，仍有 81 道题它连续 3 次都能答对[^4]。

我们因此选定了后一组配置。它让我们可以检验路由器能否把便宜模型稳定答对的题，与换用 `hy4` 可能提高得分的题区分开来。

预实验只用于选择配置。这 150 道题来自同一题库，其中 30 道后来进入了测试集。开启思考的 `hy4-flash` 没有跑完整套 300 道测试题，所以还不能据此判断它和路由方案哪个更划算。

### 2.2 题库划分与难度标注

题目来自 SuperGPQA、MMLU-Pro、MATH-500、AIME 2025、Big-Math 和 WebInstruct。我们从中选取了 1,500 道可以按规则判分的题，按选择题选项、数值或短答案核对正误。每道题由 `hy4-flash` 独立作答 3 次，`hy4` 作答 1 次。难度标签取 `hy4-flash` 答错的次数除以 3。比如 3 次里只答对 1 次，标签就记为 0.67。

我们先按题目来源和两个模型的作答情况分层抽出 300 道测试题。在剩余题目中，有 200 道是 `hy4-flash` 连错 3 次、`hy4` 也答错的。换模型无法改善这些题的结果，所以没有用它们训练或调整分流规则。测试集保留了这类题，以便评估两种模型都答不好的情况。

| 数据用途 | 题数 | 参与的实验环节 |
| :--- | ---: | :--- |
| 训练集 | 800 | 用题面和难度标签微调 Qwen3.5-0.8B |
| 验证集 | 200 | 选择训练检查点，确定分流阈值 |
| 测试集 | 300 | 固定路由器和阈值后，比较准确率与费用 |
| 未使用 | 200 | 两个模型的 4 次作答全部出错，且未被抽入测试集 |

### 2.3 从四档标签得到连续的难度分

用 LoRA 微调时，我们固定原模型的权重，只训练少量新增参数，让模型根据题面预测 `0.00`、`0.33`、`0.67`、`1.00` 四个标签。如果每次只取概率最高的标签，300 道测试题里有 299 道都会得到 `0.00`。靠这一个标签，很难再把题目按难度排出先后[^5]。

为保留其余三个标签的信息，打分脚本用教师强制（teacher forcing）分别计算四个候选标签的完整序列概率，在四个标签之间归一化，再以这些概率为权重计算难度的期望值。这样，同样最可能得到 `0.00` 的两道题，也可以得到不同的分数[^6]。

图 3 用 MATH-500 中的两道题展示了这个差别。化简 3/√27 这道题，模型给 `0.00` 的概率为 88.1%，加权后的难度分为 0.074。另一道题要求根据两个焦点和距离差求双曲线参数，`0.00` 的概率只有 57.6%，难度分为 0.319。实际作答时，两个模型都答对了根式题，双曲线题只有 `hy4` 答对。

<figure class="post-figure" data-figure="two-routes"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 151" role="img" aria-labelledby="router-lab-two-routes-zh-title"><title id="router-lab-two-routes-zh-title">两道题在同一阈值下的分流结果</title><rect class="fig-terminal" x="7" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="106" y="27" text-anchor="middle">化简 3/√27</text><path class="fig-edge" d="M106 39v19m-4-4 4 4 4-4 M106 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="106" y="80" text-anchor="middle">难度分 0.074</text><rect class="fig-s2" x="27" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="106" y="135" text-anchor="middle">hy4-flash</text><rect class="fig-terminal" x="215" y="5" width="198" height="34" rx="7"/><text class="fig-title" x="314" y="27" text-anchor="middle">求双曲线参数</text><path class="fig-edge" d="M314 39v19m-4-4 4 4 4-4 M314 91v17m-4-4 4 4 4-4"/><text class="fig-num" x="314" y="80" text-anchor="middle">难度分 0.319</text><rect class="fig-s2" x="235" y="114" width="158" height="32" rx="7"/><text class="fig-title fig-code" x="314" y="135" text-anchor="middle">hy4</text></svg><ol class="fig-steps"><li>化简 3/√27</li><li>难度分 0.074</li><li>hy4-flash</li><li>求双曲线参数</li><li>难度分 0.319</li><li>hy4</li></ol><figcaption>图 3　同一个路由器给两道题打分。分数越高，越倾向于让 hy4 作答。</figcaption></figure>

### 2.4 用验证 AUC 选择检查点

训练过程中每隔 25 步保存一次检查点。评估脚本先在 200 道验证题上给各个检查点打分，用 AUC 衡量它们区分 `hy4-flash` 首次答对和答错的题目的能力。具体来说，从答错和答对的题里各抽一道，路由器应当给答错的那道更高的分数。脚本保留验证 AUC 最高的检查点，AUC 相同才比较验证损失。参考训练共 150 步，最终选中第 125 步，验证 AUC 为 0.688[^7]。

### 2.5 在准确率约束下选择分流阈值

接下来要确定难度分高到什么程度才调用 `hy4`。我们把高于阈值的题交给 `hy4`，其余交给 `hy4-flash`。在验证集上全用 `hy4`，能答对 172 道，花费 8.27 元。实验允许准确率最多下降 1 个百分点，换算到 200 道题，就是最多少答对 2 道。

图 4 中的候选阈值来自两组数。我们把验证题的难度分和从 0 到 1 每隔 0.05 取的值合并去重，得到 219 个候选阈值。对每个阈值，按分流结果查出所选模型第一次作答的对错和费用，从至少答对 170 道的方案中选出总费用最低的一个。参考模型选出的阈值为 0.192046。按这个阈值，58 道题交给 `hy4-flash`，两档模型一共答对 170 道，花费 6.43 元。再提高到下一个候选值 0.192716，`hy4-flash` 多接了 1 道题，答对总数就降到了 169 道[^8]。

<figure class="post-figure" data-figure="validation-sweep" data-widget="router-lab-threshold"><ol class="fig-steps"><li>最低费用的达标方案是阈值 0.192046，答对 170 题，花 6.43 元。</li></ol><figcaption>图 4　切换上方的 5 个阈值，蓝点会在 219 个候选方案中标出当前选择。蓝色虚线是答对 170 题的达标线。</figcaption></figure>

## 3. 在 PenguinHarness 桌面端复现实验

这次微调用到的训练集、验证集和两档模型的作答记录都已随实验公开。用 [LlamaFactory](https://github.com/hiyouga/LlamaFactory) 训练前，需要登记数据集，写好训练配置，再把训练产物交给评估程序。下面通过桌面端的两次对话完成这些工作。第一次让 Agent 准备训练任务，第二次让它评估训练出的路由器[^9]。

### 3.1 准备训练环境

准备一台装有 NVIDIA 驱动、Docker、NVIDIA Container Toolkit 和 `uv` 的 Linux 主机，建议至少有 24 GB 显存和 45 GB 可用磁盘。手册使用的是 32 GB 的 RTX 5090。首次下载镜像和模型约需 30 到 60 分钟。缓存就绪后，这次训练用了约 6 分钟，评估用了约 5 分钟。

### 3.2 配置 Agent 使用的模型

安装 [PenguinHarness 桌面端](https://penguin.ooo/download/)，在「模型库」中点 DeepSeek 右侧的齿轮，打开「分组设置」，填入 API Key 并保存。手册选用 DeepSeek V4.1 Flash 作为 Agent 的默认模型。它负责读写文件、提交训练任务和运行评估脚本，显卡上微调的模型仍是 Qwen3.5-0.8B。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-model-key-zh.webp" width="1440" height="911" style="aspect-ratio:1440/911" loading="lazy" alt="DeepSeek 分组设置中的 API Key 输入框和保存按钮" />

### 3.3 连接训练机器，安装插件

如果显卡在远程服务器上，在「机器管理」中点「添加机器」，填写 SSH 地址、用户名和端口，选择登录方式。图中的 `my-gpu-server` 是给机器起的名字，主机地址请填自己的服务器地址。

等服务器显示「运行中」，在「智能体」里点「手动创建」，把「位置」设为刚才添加的机器。我们给 Agent 起名叫 LlamaFactory Lab，ID 填 `lf_lab`。如果用本机显卡，跳过添加机器这一步，创建 Agent 时直接选本机。

<div class="my-4 grid items-start gap-4 sm:grid-cols-[773fr_620fr]">
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-add-zh.webp" width="773" height="1000" style="aspect-ratio:773/1000" loading="lazy" alt="添加机器时填写 SSH 主机地址、用户名、端口和密钥信息" />
<img class="w-full rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-agent-zh.webp" width="620" height="1000" style="aspect-ratio:620/1000" loading="lazy" alt="创建 LlamaFactory Lab 时将运行位置选为 my-gpu-server" />
</div>

从 [LlamaFactory 0.4.0 发布页](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/use-llamafactory-v0.4.0) 下载 `penguinharness-use-llamafactory-0.4.0.tgz`。在「插件」页右上角选中训练机器，点「导入插件」，上传这个文件，再把 LlamaFactory 安装到刚创建的 Agent。看到「已添加给 LlamaFactory Lab」后，点「打开」进入工作台。以后也可以从「应用中心」进入。

<div class="mx-auto max-w-sm">
<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-machine-plugin-zh.webp" width="896" height="716" style="aspect-ratio:896/716" loading="lazy" alt="服务器上的 LlamaFactory 0.4.0 已添加给 LlamaFactory Lab，可直接打开工作台" />
</div>

### 3.4 在工作台确认显卡和工作目录

从「应用中心」进入时，远程工作台在「远程机器应用」里。点开标有 `my-gpu-server` 的 LlamaFactory，看输入框下方列出的显卡、Docker 和训练镜像。图中有两张 RTX 5090，这次只用第一张。如果工作台提示缺少镜像，点「让 AI 准备环境」，等检查通过后再开始训练。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-workbench-empty-zh.webp" width="1440" height="778" style="aspect-ratio:1440/778" loading="lazy" alt="新建训练页列出两张 RTX 5090、Docker 和 LlamaFactory 镜像" />

如果系统盘空间不够，点工作台右上角的齿轮，把工作目录改到数据盘，点「使用这个目录」。切换目录后，之前的训练记录仍在原处。找不到旧任务时，切回原来的目录就能看到。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-work-folder-zh.webp" width="1330" height="940" style="aspect-ratio:1330/940" loading="lazy" alt="在工作目录设置中选择数据盘上的文件夹，可在下方切回用过的目录" />

### 3.5 用对话生成训练配置

点「新建训练」，把下面这段话粘贴到输入框里。按实际情况改好显卡编号，再点「发送」。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="发给工作台的训练请求">从 https://github.com/Prism-Shadow/penguin-harness-llm-dev 的 router-lab-manual-v1.3 版本导入 router-lab/data/llamafactory 下的 router_train.json 和 router_val.json。按 router-lab/configs/train/sweep/s-lora16.yaml 的配方，对 Qwen3.5-0.8B 做 LoRA 微调。只用 GPU 0，训练 3 轮，每 25 步验证并保存。任务名用 router-lora-1。请先列出配置清单，等我确认后再训练。</figure>

收到请求后，Agent 会从实验仓库取回 `router_train.json` 和 `router_val.json`，在工作台登记数据集，然后按 `s-lora16` 配方生成训练清单[^10]。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-agent-working-zh.webp" width="1440" height="817" style="aspect-ratio:1440/817" loading="lazy" alt="在新建训练对话里提交 router-lora-1，Agent 正在检查数据文件并准备配置" />

先核对数据集，训练用 800 道题，验证用另外 200 道。再检查 LoRA 秩 16、alpha 32、dropout 0.05 和学习率 `1e-4`。单卡每批处理 2 道题，累积 8 批更新一次参数，相当于每步用 16 道题。这样一轮正好 50 步，3 轮共 150 步。如果清单上的步数对不上，可以先检查显卡数量、批大小和梯度累积步数。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-checklist-zh.webp" width="882" height="1000" style="aspect-ratio:882/1000" loading="lazy" alt="router-lora-1 训练清单，已选 GPU 0、LoRA、3 轮、批大小 2 和梯度累积 8 步" />

### 3.6 启动训练，查看损失曲线

点「确认并开始训练」。清单变为只读后，点底部的「已开始训练 router-lora-1」进入任务页。关掉对话以后，也能从工作台左上角的「任务」找到它。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-started-zh.webp" width="1440" height="642" style="aspect-ratio:1440/642" loading="lazy" alt="训练清单底部出现已开始训练 router-lora-1 的链接" />

打开「曲线」页。图中左侧已经画出了训练损失，右侧还没有数据。我们每 25 步才做一次验证，等第一次验证结束，右图就会出现第一个点。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-task-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="任务刚运行到第 25 步，训练损失已下降，右侧正在等待首次验证结果" />

跑完 150 步，右图有了 6 个点。训练损失在前 20 步下降得最快，随后趋于平稳。验证损失在第 75 步略有回升，之后又降了下来。如果训练损失还在下降，验证损失却连续几次上升，就要留意过拟合。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-curves-zh.webp" width="1440" height="688" style="aspect-ratio:1440/688" loading="lazy" alt="150 步训练结束后的两条曲线，验证损失在第 75 步短暂回升后继续下降" />

### 3.7 用失败日志排查配置错误

如果任务刚启动就退出，可以在失败页点「让 AI 看看」。为了试试它能查出什么，我们把模板名故意写成了 `qwen3_5x`。Agent 从日志里找到了多余的 `x`，把模板改回 `qwen3_5`，保留原来的数据集和训练参数，重新列出清单供确认。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-diagnose-zh.webp" width="1440" height="649" style="aspect-ratio:1440/649" loading="lazy" alt="任务日志提示找不到 qwen3_5x 模板，Agent 说明原因并列出修正后的配置" />

### 3.8 对照参考结果评估 300 道题

回到 LlamaFactory Lab，在空目录里新建对话。如果训练时改过任务名，记得同步修改下方的请求。评估时只会保留验证 AUC 选出的检查点，需要其他检查点时请先备份。

<figure class="post-figure" data-widget="router-lab-prompt" aria-label="发给 Agent 的评估请求">请在当前目录获取 https://github.com/Prism-Shadow/penguin-harness-llm-dev 的 router-lab-manual-v1.3 版本，找到工作台任务 router-lora-1 的训练输出。用训练时的显卡，按 Router Lab 的 s-lora16 配方评估这次训练。先在 200 道验证题上选择检查点和阈值，再评估完整的 300 道测试题。请把这次结果与仓库中 s-lora16 的参考结果并排列表，给出检查点步数、验证 AUC、阈值、答对题数、准确率、答题费和节省率，并告诉我评估报告保存在哪里。</figure>

下图左列的 `router-lora-1` 是工作台刚训练的模型，右列的 `s-lora16` 是仓库里的参考模型。两次训练用了同一份配方。工作台这次选中第 150 步，答对 216 道（72.0%），节省 6.9%。参考模型选中第 125 步，答对 212 道（70.7%），节省 17.4%。想知道差距出在哪里，可以先看最后一行，工作台这次把 83.3% 的题交给了更贵的模型。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-evaluate-zh.webp" width="1440" height="799" style="aspect-ratio:1440/799" loading="lazy" alt="工作台评估对照表，router-lora-1 的验证 AUC 为 0.6755，s-lora16 为 0.6880" />

### 3.9 在任务页比较不同学习率

在[这次工作台实验](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/a-retrain-compare.json)中，我们又在任务页点「RSI 自进化」和「开始」，让 Agent 只改学习率，试两轮。原来用 `1e-4` 时，最低验证损失为 0.1659。第一轮把学习率加倍到 `2e-4`，损失升到 0.1664。第二轮取中间值 `1.5e-4`，损失又升到 0.1670。两轮共用约 14 分钟，原来的学习率仍然最好。如果换一组参数能降低验证损失，还要再跑一次路由评估，看看准确率和费用有什么变化。

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/router-lab-rsi-zh.webp" width="1440" height="668" style="aspect-ratio:1440/668" loading="lazy" alt="工作台对比基线和两轮调参结果，原学习率 1e-4 的验证损失最低" />

## 4. 测试结果与对照实验

### 4.1 三种答题策略的费用与准确率

比较三种策略时，我们固定每道题的作答记录。全用某个模型，就按它第一次作答的结果计分、计费。使用路由器，就按它为每道题选出的那个模型计算。这样，同一道题交给同一个模型时，三个方案查到的是同一笔账[^11]。

参考路由器把 212 道题交给 `hy4`，另外 88 道交给 `hy4-flash`。两组共答对 212 道，准确率为 70.7%，答题费用为 12.20 元。与全用 `hy4` 相比，少答对 5 道，少花 2.56 元。

<figure class="post-figure" data-figure="test-cost"><svg class="fig-svg" style="min-width:0" viewBox="0 0 420 191" role="img" aria-labelledby="router-lab-test-cost-zh-title"><title id="router-lab-test-cost-zh-title">300 道测试题上三种策略的答对题数和答题费用</title><text class="fig-title" x="4" y="19" text-anchor="start">答题策略</text><text class="fig-title" x="115" y="19" text-anchor="start">答对题数 / 300</text><text class="fig-title" x="282" y="19" text-anchor="start">答题费（元）</text><path class="fig-axis" d="M4 31H416"/><text class="fig-label" x="4" y="63" text-anchor="start">hy4</text><text class="fig-num" x="115" y="53" text-anchor="start">217   (72.3%)</text><text class="fig-num" x="282" y="53" text-anchor="start">14.76</text><rect class="fig-terminal" x="115" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="61" width="96.93" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="61" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="61" width="131.83" height="9" rx="2.00"/><path class="fig-axis" d="M4 86H416"/><text class="fig-title" x="4" y="118" text-anchor="start">LoRA 分流</text><text class="fig-num" x="115" y="108" text-anchor="start">212   (70.7%)</text><text class="fig-num" x="282" y="108" text-anchor="start">12.20</text><rect class="fig-terminal" x="115" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="116" width="94.69" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="116" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="116" width="108.96" height="9" rx="2.00"/><path class="fig-axis" d="M4 141H416"/><text class="fig-label" x="4" y="173" text-anchor="start">hy4-flash</text><text class="fig-num" x="115" y="163" text-anchor="start">182   (60.7%)</text><text class="fig-num" x="282" y="163" text-anchor="start">0.04</text><rect class="fig-terminal" x="115" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="115" y="171" width="81.29" height="9" rx="2.00"/><rect class="fig-terminal" x="282" y="171" width="134" height="9" rx="2"/><rect class="fig-s1" x="282" y="171" width="0.38" height="9" rx="0.19"/></svg><ol class="fig-steps"><li>答题策略</li><li>答对题数 / 300</li><li>答题费（元）</li><li>hy4</li><li>217   (72.3%)</li><li>14.76</li><li>LoRA 分流</li><li>212   (70.7%)</li><li>12.20</li><li>hy4-flash</li><li>182   (60.7%)</li><li>0.04</li></ol><figcaption>图 5　分流比全用 hy4-flash 多答对 30 道，比全用 hy4 少答对 5 道，少花 2.56 元。</figcaption></figure>

图 5 中，路由器把 29.3% 的题交给了便宜模型，为什么只省下 17.4% 的答题费？按实际 token 用量算，这 88 道题原本只花了 2.574 元，平均每题约 0.029 元，低于整套题平均每题的 0.049 元。换成 `hy4-flash` 后，这 88 道题只花了 0.013 元。能省下多少钱，取决于换掉的是哪些题。

### 4.2 微调方法与训练目标的对照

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

## 5. 分流案例分析

### 5.1 哪些题改变了总分

回到开头的问题。图 1 中两个模型都答对的 156 道题，路由器挑出了 61 道交给 `hy4-flash`，省下 0.97 元。还有 10 道题两个模型都答错了，换模型也省了 0.63 元。图 6 中，这 71 道题只改变了账单。

剩下的 17 道题改变了总分。换成 `hy4-flash` 后，11 道由对变错，6 道由错变对，合计少答对 5 道。放到 300 道测试题里，准确率下降了约 1.7 个百分点。选阈值时规定的 1 个百分点只约束验证集上的成绩，换一批题就可能超出。

<figure class="post-figure" data-figure="routed-answers" data-widget="router-lab-outcomes"><figcaption>图 6　每格代表一道题，从左到右、逐行按难度分递增。切换到「最后 7 道」，可以看到最靠近阈值的题换模型后发生了什么。</figcaption></figure>

前 81 道里，6 道由对变错，另有 6 道由错变对，总分没变。最后 7 道的分数介于 0.186908 和 0.191345 之间，都略低于阈值 0.192046。其中 5 道只有 `hy4` 答对，另两道换模型前后得分相同。

### 5.2 同样分给了便宜模型，两道题怎么错的

其中一道 [Big-Math 极坐标题](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/candidates.jsonl) 得了 0.186908 分。题目给出 A(2, π/3) 和 B(5, 5π/6)，要求三角形 AOB 的面积。两条边的夹角正好是 π/2，面积为 2 × 5 ÷ 2 = 5。`hy4` 答对了，`hy4-flash` 第一次给出 5√3/2，另外两次也都答错。

另一道 MATH-500 年龄题得了 0.188166 分，正确答案是 10 岁。[三次作答记录](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/answers.jsonl)里，`hy4-flash` 依次回答了 11、10、10。它只错了一次，恰好是计入测试成绩的第一次。路由器学的是三次作答中的出错比例，每道测试题却只按一次作答计分，两种情况在这张答卷上都丢了 1 分。

这 7 道题是看完测试结果后才找出来的。把分界线挪到它们前面，当然能改善这份答卷的成绩，但这样就用测试答案调了阈值。我们保留验证集选出的 0.192046，报告它在新题上的实际表现。

### 5.3 同一配方训练三次，节省率为什么不同

图 7 对比了参考模型和[中文实验手册](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)中的两次重训结果。三次训练得到的路由器都在同一批题上评估，各自在验证集上选阈值[^13]。

<figure class="post-figure" data-figure="training-runs" data-widget="router-lab-runs"><figcaption>图 7　蓝条表示交给 hy4-flash 的题目占比，绿条表示相对全用 hy4 节省的答题费。两组条形使用同一百分比刻度。</figcaption></figure>

从参考模型到工作台这次重训，交给 `hy4-flash` 的题从 88 道减到 50 道，多花的钱换回了 4 道正确答案。服务器重训的 66 道介于两者之间。

在 200 道验证题上，多错一道题就会让准确率下降 0.5 个百分点。前面选阈值时，参考模型刚好答对 170 道。如果重训后有几道题在难度排序中的位置发生变化，原本达标的分流方案就可能被淘汰。这两次重训都把更多题交给了 `hy4`，测试准确率略有提高，相应地，节省的费用也少了。

## 6. 总结与讨论

把实验换成自己的业务数据时，可以先让两个模型回答同一批有明确验收标准的请求，逐条找出只有强模型能做对的部分。再把样本分成训练、验证和测试三组，按实际能接受的错误率确定阈值。对于人工复核代价高的任务，还要把分流后新增的错误单独拿出来看。

本文的费用只包含答题模型的推理费。以参考训练为例，每 300 道题省下 2.56 元，平均每道题约 0.0085 元。即使可以接受少答对 5 道题，分摊到每道题上的数据标注、训练和路由推理成本也要低于这个数，使用路由器才会降低总成本。

[^1]: [Router Lab v1.3 实验手册与数据](https://github.com/Prism-Shadow/penguin-harness-llm-dev/releases/tag/router-lab-manual-v1.3)
[^2]: [测试集策略对比（main.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/main.md)
[^3]: [两个模型的逐题作答记录（outcomes_test.jsonl）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/outcomes_test.jsonl)
[^4]: [预实验、题库来源与难度标注（data/README.md）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/data/README.md)
[^5]: [逐题难度预测（s-lora16.jsonl）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/predictions/s-lora16/s-lora16.jsonl)
[^6]: [难度打分脚本（score.py）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/tools/score.py)
[^7]: [检查点筛选与评估规则](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/scripts/04_evaluate.sh)
[^8]: [219 个候选阈值的验证结果（s-lora16.val.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.val.json)
[^9]: [LlamaFactory 工作台操作指南](https://github.com/Prism-Shadow/penguin-harness-llm-dev/tree/router-lab-manual-v1.3/router-lab/manual)
[^10]: [LoRA 训练配置（s-lora16.yaml）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/configs/train/sweep/s-lora16.yaml)
[^11]: [300 道测试题的分流结果（s-lora16.test.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/metrics/s-lora16.test.json)
[^12]: [各次训练的验证 AUC（sweep.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/results/sweep.json)
[^13]: [三次训练的分流对比（your-run.json）](https://github.com/Prism-Shadow/penguin-harness-llm-dev/blob/router-lab-manual-v1.3/router-lab/manual/src/slides/zh-CN/your-run.json)
