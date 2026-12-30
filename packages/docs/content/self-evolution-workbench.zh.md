---
title: 自进化工作台
description: 在默认 Agent 的自进化工作台中创建 Benchmark、给 Agent 打分，并根据分数改进 Agent。
---

自进化工作台是衡量和改进 Agent 的地方。它是默认 Agent `default_agent` 的一个工作台，由内置插件 `rsi-workbench`（`@penguinharness/rsi-workbench`）安装，和其他应用一样在应用中心的窗口中打开。**Benchmark** 是一组题目，每道题包含任务题干和一份私有的评分细则。Benchmark 属于装着这个工作台的 Agent，一个 Benchmark 可以给 Project 里的任何 Agent 打分。

- 要创建 Benchmark，见[让 AI 创建 Benchmark](#让-ai-创建-benchmark) 或[手动创建 Benchmark](#手动创建-benchmark)。
- 要从仓库文件夹或 zip 导入 Benchmark，或者把它下载下来，见[导入 Benchmark](#导入-benchmark) 和[导出 Benchmark](#导出-benchmark)。
- 要查看题目、分数曲线和历次评估，见[查看 Benchmark](#查看-benchmark)。
- 要给 Agent 打分，见[评估 Agent](#评估-agent)。
- 要根据分数改进 Agent，见[优化 Agent](#优化-agent)。
- 要换一批题目或清理 Benchmark，见[替换 Benchmark](#替换-benchmark) 和[删除 Benchmark](#删除-benchmark)。

这些页面背后的评估与优化机制，见[自我进化](/self-improvement)。

## 打开自进化工作台

在**应用中心**选择**自进化工作台**。它占据应用网格的位置打开；打开期间，侧栏的**应用**分组会列出它，和其他应用一样，在它那一行的菜单里可以全屏、刷新和关闭。它的地址为 `/apps?app=default_agent/benchmark`，其中的 `at` 记录工作台内的位置。页面以卡片形式列出这个工作台的 Benchmark。

旧地址 `/benchmark`、`/benchmark/<id>` 及其查询串会打开窗口中的同一位置：优先是默认 Agent 的工作台，其次是本 Project 中另一个装有它的 Agent，已从应用中心移出的也照样打开。哪个 Agent 都没有装时，打开应用中心并给出「安装到默认 Agent」。

和其他工作台一样，可以在应用中心里隐藏它，在默认 Agent 的[工作台](/agents#工作台)子页上停用或移除它，也可以从插件库把它装到别的 Agent 上，见[在 Agent 上安装插件](/skills#在-agent-上安装插件)。

标题下方有三张带编号的步骤卡片，概括了整个循环：**出题**、**评估**和**优化**。每张卡片都写明在哪里做这一步：用右上角的创建按钮，或者在某个 Benchmark 上点**使用**，再选对应的标签页；**优化**卡片还提示可以换一种自进化算法。右上角有**导入评估集**、**用 AI 创建**和**手动创建**，Project 的每个成员都可以使用，见[导入 Benchmark](#导入-benchmark)。

每张 Benchmark 卡片显示：

- 标题、目录名和描述；
- 题目数量和每题运行次数；
- 最近一次评估的时间，以及测过的 Agent；
- 分数走势小图，以及最新分数和它相对同一[标签](#分数曲线)下上一次评估的变化。

卡片上的操作有**使用**、**查看**和一个删除图标。直接点卡片和点**查看**效果相同。

要缩小列表范围，在搜索框里输入即可，搜索匹配标题、描述和被测 Agent。带 `?agentId=<agent>` 的位置（例如旧的 `/benchmark?agentId=<agent>` 链接）只列出评估过这个 Agent 的 Benchmark；点**显示全部**可以重新看到所有 Benchmark。

卡片下方的**创建与导入任务**列出在这里发起的最近三个创建与导入任务，见[任务列表](#任务列表)。

### 这些 Benchmark 属于谁

每个装有这个工作台的 Agent 都有自己的一套 Benchmark，存放在该工作台的数据目录里：Project 中的 `agents/<agent>/app/data/benchmark/`，默认 Agent 的即 `agents/default_agent/app/data/benchmark/`。

- 移除工作台会删除它的 Benchmark；停用则保留。
- 导出 Agent 时勾选**工作台**下的**含其数据**，会把它们连同评估记录与 `.jobs/` 中的运行结果一并带走；用这样的包覆盖导入时，会整体替换它们。见[导出和导入 Agent](/agents#导出和导入-agent)。
- 装到别的 Agent 上时，工作台在首次加载时写入自己的一套 Benchmark，看不到默认 Agent 的那一套。
- Project 的任何成员都可以创建、导入、覆盖和删除 Benchmark。

管理员还能看到各台已连接机器上同一 Agent 的工作台中的 Benchmark，按 id 合并进列表。只在某台机器上有的副本标为 `[SSH: <machine>]`：可以查看，不能在这里删除；任务也只在本服务器上发起。尚未升级的机器经它的旧接口读取。

### 尚未就绪的 Benchmark

未完成的 Benchmark 显示为遮罩状态：卡片变暗并盖上一条提示，**使用**和**查看**不可用，它的页面也在题目和曲线的位置显示同样的提示。只有删除图标仍然可用。

- **构建中**：AI 还在出题并校准难度，完成后即可打开这个 Benchmark。
- **创建失败**：难度校准没有完成。删除这个 Benchmark，再重新创建。

### 示例 Benchmark

工作台自带 `example-benchmark`，其中的示例评估测的是 `default_agent`，所以页面一开始就有数据。它在工作台首次加载时写入：删掉之后就不会再出现。

示例与内置 Benchmark 各只写入一次。工作台更新后新增的 Benchmark 会在下次加载时写入；你已有的 Benchmark 出了新版本，不会覆盖你的副本，而是在它的卡片上提示更新（刷新图标，提示里写明版本）。更新会用新版本替换这个 Benchmark，并删除它的评估记录，所以会先请你确认；正在评估的 Benchmark 要等评估结束后才能更新。

### 内置 Benchmark

工作台还自带一批取自公开评测集的 Benchmark：**PenguinHarness Benchmark Sec A** 到 **Sec E**，每个都是挑选出的、能在纯 CPU 的 Docker 环境里运行的子集；以及 **GDPEVO Essential** 六个场景各自的 Train/Test 包。各自的描述里写明了原始评测集：

| Benchmark | 原始评测集：衡量什么 |
| --- | --- |
| `penguinharness-benchmark-sec-a` | rag-bench-essential（Data Analysis Bench）：基于报告、表格、文档库、调查微观数据与 SQL 数据库的数据分析 |
| `penguinharness-benchmark-sec-b` | DeepSWE v1.1：在真实开源仓库里实现功能、修复缺陷 |
| `penguinharness-benchmark-sec-c` | AutomationBench：跨模拟 SaaS 应用的业务流程 |
| `penguinharness-benchmark-sec-d` | Terminal-Bench-Science 0.1：研究级的科学计算 |
| `penguinharness-benchmark-sec-e` | Terminal-Bench 4.0：在终端里完成的高难度真实任务 |
| `penguinharness-benchmark-gdpevo-essential-<scenario>-train` | GDPEVO Essential：一个业务场景下的五道训练题，展示为五个 Case，在同一 Agent Session 和容器中连续训练 |
| `penguinharness-benchmark-gdpevo-essential-<scenario>-test` | GDPEVO Essential：对应场景下的五道独立测试题 |

GDPEVO Essential 按场景独立开展自进化：先完成五个 Train Case 的学习，冻结学到的 Agent State，再评估配对的 Test 包。训练只启动一次，共用一个 Session 和容器，用量也只计一次。Case 题干写明启动方式和每道题的分数来源。测试题各自使用新的容器和 Session。GDPevo 的答案是公开的，所以做 GDPevo 的题时，Agent 只能访问模型服务的 API 主机，连不上互联网。

任务以 [Harbor](https://github.com/harbor-framework/harbor) 任务的形式在 Docker 里运行。任务文件不在 PenguinHarness 里：每个 Benchmark 的任务放在其清单 `data_url` 指向的公开仓库中（例如 Sec A 的 [Prism-Shadow/data-analysis-bench](https://github.com/Prism-Shadow/data-analysis-bench)），运行它们的规则也写在那里。在任务里运行 PenguinHarness 的适配器由它们共用，放在 [Prism-Shadow/penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark)。题干写着任务的简述，链接任务文件夹、运行规则和适配器（各自固定在一个提交上），并给出启动任务的命令。分数由任务自己的验证器决定：通过得 100 分，未通过得 0 分；能给部分正确的答案打分的评分器（如 GDPevo 的）按答对的比例给分。

**评估之前**

- 执行评估的 Agent 所在机器装有 Docker（含 Compose v2）和 [uv](https://docs.astral.sh/uv/)，并能访问 GitHub、Docker Hub、nodejs.org、npm 仓库和模型服务。
- 被测 Agent 所用的模型，即**被测 Agent 使用的模型**里选的那个，已在**模型库**页面保存了 API key。评估会把这一条模型配置复制进每个任务容器，不需要 Vault。
- 执行评估的 Agent 的 `agent-evaluation` Skill 是 `rsi-workbench` 插件提供的版本，即 2026.11.26.1 或更新版本：它把仓库检出放在工作台的缓存目录里，并按题干链接的共用适配器运行。装有旧副本（来自原先的 `agent-evaluation` 插件）的 Agent 会一直保留它，直到你在**插件市场**页面更新。

它们按普通 Benchmark 的方式评估，见[评估 Agent](#评估-agent)。执行评估的 Agent 的 `agent-evaluation` Skill 从题干认出这类题，并按仓库里的规则运行：评估先按题干给出的提交取一次仓库，再为每道独立题目的每次运行跑一次 Harbor trial。每个 trial 都要独占一个 Docker 网络，而主机上的网络数量有限，所以同时至多跑四个；你另给了上限时以你的为准（最多八个），例如写在评估的**说明**里。同一台机器上的几个评估分摊这个上限。一个 trial 结束，下一个随即开始，不按批次等待。评估还会为每份仓库检出构建一次安装包，内含 Node.js 和 PenguinHarness CLI：trial 直接解包，不必再在各自的任务容器里安装，每个约省两分钟；安装包构建失败时，容器改为联网安装。被测 Agent 带着自己的 Agent State 在任务容器里运行，一次 trial 从几分钟到一小时左右不等（含镜像构建）。仓库检出放在工作台的缓存目录，即数据目录旁边的 `app/cache/benchmark/harbor/`，由它的各个 Benchmark 共用，缺失时重新获取。每次 trial 的文件，包括 Agent 的 Trace 和验证器的输出，都留在该 Benchmark 的 `.jobs/` 目录下；这次运行记在 Session id `harbor:<trial 名>` 名下，评估详情弹窗里可以复制它。

Sec A 到 Sec E 跑一次大约花多少钱、PenguinHarness 在这些题上得分如何（三次尝试的准确率、成本、Token 数与耗时），见仓库里的 [results/v0.2.13](https://github.com/Prism-Shadow/penguin-harness-benchmark/blob/main/results/v0.2.13/README.md)。这几套题按那里实测所用的模型校准过难度，所以分数只描述这些题，不代表上游完整评测集上的水平。

它们自带的评估记录为空。它们和示例一样，只在工作台首次加载时写入，此后不再写入：删掉的不会再出现。从早先版本升级上来的 Project 保留原有的 Benchmark，不补上原本没有的（见[升级之后](#升级之后)）。要补上缺少的那个，从它的包文件夹导入即可（见[导入 Benchmark](#导入-benchmark)）。

## 发起任务

**用 AI 创建**、**让 Agent 导入**、**评估**、**优化**和**问 AI** 都是把工作交给 Agent 的表单。每个表单都以**开始**结束，折叠的**完整提示词**上方是**审批模式**。

- **审批模式**决定任务所在对话里工具调用的审批方式：新建对话可选的四种模式之一（见[开始对话](/chat#开始对话)），缺省为**全部放行**。命令策略要求询问的步骤仍会等待审批。
- **开始**以你的身份立即发起任务：在执行工作的 Agent 上新开一个对话并发出请求，所需的 Skill 已选好。这个对话就是你的对话，和你亲自发送的一样：它出现在你的侧栏，带审批角标与完成通知。页面顶部有一行确认已开始，附**打开对话**。
- 执行工作的 Agent 缺少任务离不开的 Skill 时，任务不会发起：表单写明缺少哪个 Skill，并给出**安装**，为该 Agent 安装提供它的插件；装好后再按一次**开始**。
- **完整提示词**以只读方式显示**开始**将发出的请求，附**复制提示词**。

### 任务列表

Benchmark 的页面在**任务**下列出在它上面发起的任务。每行显示任务的种类、对话的标题，以及当前状态：**进行中**、**等待审批**（把鼠标移上去可以看到有几个步骤在等）或**已结束**。**打开对话**会最小化窗口并打开那个对话。列表页的**创建与导入任务**显示最近三个创建与导入任务，它们不属于任何 Benchmark。

只列出你能打开的对话，状态也只在页面可见时读取。对话没有失败状态，所以失败的任务显示为**已结束**：打开它的对话看看是怎么结束的。

## 让 AI 创建 Benchmark

AI 为一个 Agent 出题，逐题试测来校准难度，并记录这个 Agent 的第一个分数，也就是基线分。

1. 在工作台右上角，选择**用 AI 创建**。
2. 在**让 AI 创建 Benchmark** 对话框中，选择**被测 Agent**，也就是这套题要考的 Agent。分数会记在它名下。
3. 描述要考察的能力和场景，或者从**试试这些示例**里选一个作为起点。
4. 可选：修改**审批模式**。
5. 选择**开始**。任务在一个新对话中开始，并已选好 `benchmark-design` 和 `agent-evaluation` 两个 Skill。

对话框里「将由『…』在新对话中完成」这一行写明了实际出题的 Agent：Project 的默认 Agent，而不是被测 Agent。

Builder 试测题目和记录基线分时，都用这个新对话的模型来运行被测 Agent。之后在**评估**标签页发起的评估，用**被测 Agent 使用的模型**里选的模型运行它，这一项预设为它最近一次评估所用的模型；图表会为每个模型单独画一条线。想让之后的分数和基线分落在同一条线上，保留这个预设即可。

出题期间，这个 Benchmark 的卡片显示**构建中**。记录好基线分后，Benchmark 即可打开。校准失败时，卡片显示**创建失败**，删除这个 Benchmark 再重新创建即可。

## 手动创建 Benchmark

1. 在工作台右上角，选择**手动创建**。
2. 在**手动创建 Benchmark** 表单中，填写**标题**、**Benchmark id** 和**描述**。id 也是目录名，只能包含字母、数字、`_` 和 `-`。它随你输入的标题自动生成 kebab-case 的 id，并避开工作台已有的 id，直到你亲手改动它为止；生成时不调用模型。
3. 设置**每题运行次数**，取 1 到 1000 之间的整数。评估和优化默认把每道题运行这么多次，再取平均。
4. 为每道题填写**目录名后缀**、**题目标题**、**题干**和**评分细则**。题干交给被测的 Agent；评分细则列出可观察的评分项，合计 100 分，永远不会交给被测的 Agent。点**添加题目**可以再加一道题。
5. 选择**创建 Benchmark**。这个 Benchmark 的页面随即打开。

手动创建时不用选择 Agent：Benchmark 属于这个工作台，每次评估各自记录它测试的 Agent。手动创建的 Benchmark 立即发布，但还没有基线分，所以优化之前，先用它[评估 Agent](#评估-agent)。

## 导入 Benchmark

Benchmark 也可以以**包**的形式导入：它的 `benchmark_config.toml` 和全部题目，不带任何人的分数。Project 的任何成员都能导入。

1. 在工作台右上角，选择**导入评估集**。
2. 从弹窗的两种方式中选一种：
   - **让 Agent 导入。**在**评估集来源**中粘贴仓库文件夹链接、本地路径或描述，也可以从 [Prism-Shadow/penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark) 的四个示例中选择。可以修改**审批模式**，然后点**开始**。展开**完整提示词**可在弹窗中预览或复制请求。
   - **上传 zip。**点**选择 zip 文件**，选择导出的评估集包，或根目录（或唯一的顶层目录）里有 `benchmark_config.toml` 和各个 `CASE-*` 文件夹的 zip。
3. 如果已有同 id 的 Benchmark，会先弹出确认再覆盖。覆盖会替换它的全部文件，并删除它的评估记录与运行结果，无法撤销。这个 Benchmark 的评估还有 trial 在它的 `.jobs` 文件夹里运行时，覆盖会被拒绝，因为评估会接着往新副本里写：等评估结束后再导入。

执行导入的是 Project 的默认 Agent。它将链接固定到一个提交，把包取回临时目录并读完文件，然后直接将 `benchmark_config.toml` 和各个 `CASE-*` 文件夹复制到提示词写明的 Benchmark 目录，即本工作台数据目录中的 `<id>/`（默认 Agent 的工作台为 `<app_data_dir>/agents/default_agent/app/data/benchmark/<id>/`），在 `[origin]` 中记录来源，并新建内容为 `evaluations: []` 的 `scoreboard.yaml`。目标目录已存在时会先询问，仍在评估的目录不能替换。你也可以自行复制这些文件，工作台直接从磁盘读取。

包里不带分数：导入的 Benchmark 没有评估记录，先用它[评估 Agent](#评估-agent)。zip 不是包时，上传会被拒绝并说明原因：

- 里面有 `scoreboard.yaml`、`.jobs` 文件夹或其他以 `.` 开头的条目，或者顶层除了 `benchmark_config.toml` 和 `CASE-*` 文件夹还有别的东西；
- 里面有符号链接、含控制字符的名字，或者只有大小写不同的两个名字；
- `status` 不是 `published`，或者某道题缺少 `statement/README.md` 或 `rubric/README.md`；
- 顶层文件夹的名字与清单的 `id` 不同，或者清单放在 zip 根目录却没有写明 `id`；
- 清单超出手动创建表单允许的范围：标题超过 200 个字符、描述超过 2,000 个字符，或每题运行次数超过 1,000；
- zip 超过 14 MB，或者解开后单个文件超过 5 MB 或合计超过 20 MB。

> [!NOTE]
> 只导入来源可信的 Benchmark。包是供评估方和被测 Agent 阅读的文本，其中的内容不会自行运行。

## 导出 Benchmark

1. 打开 Benchmark 的页面。
2. 在页头目录路径旁边，选择**导出**图标。

下载的 `<benchmark>-v<version>.zip`（没有版本的 Benchmark 为 `<benchmark>.zip`）就是这个 Benchmark 的包：磁盘上原样的 `benchmark_config.toml`（含来源）和全部题目。它不含记分板、`.jobs` 文件夹、其他以 `.` 开头的条目和符号链接，可以再次导入本工作台、别的 Agent 的工作台或其他服务器。只有已发布的 Benchmark 才有包：构建中、创建失败或清单无法读取的 Benchmark 没有**导出**。

## 查看 Benchmark

点 Benchmark 卡片或**查看**，打开这个 Benchmark 的页面。**返回列表**回到列表页。

页头在标题旁边写出 Benchmark 在 Project 中的目录（默认 Agent 的工作台为 `agents/default_agent/app/data/benchmark/<benchmark>`），附带复制其绝对路径的**复制目录路径**按钮（已发布的 Benchmark 还有**导出**按钮）；清单带版本时还写出 Benchmark 的版本（例如 `v0.1.2`），另有它自己的**使用**按钮。Agent 从仓库文件夹导入的 Benchmark 另在**来源**处链接那个文件夹。详情下方的**任务**列出在这个 Benchmark 上发起的任务，见[任务列表](#任务列表)。

### 题目

**题目**区域列出这个 Benchmark 的所有题目。点某道题的**查看详情**即可打开它。

题目对话框用和插件详情相同的文件浏览器展示题目文件：左侧是逐级展开的文件树，右侧是只读预览。文件树有两个顶层文件夹：

- **任务材料**：被测的 Agent 据此作答。
- **评分标准**：评估方据此打分。这个文件夹标注着**被测 Agent 不可见**。

题目 README 中的图以源码显示在代码块里。

### 分数曲线

**分数随时间变化**图表按时间画出每次评估的分数，每个**标签**一条线。标签由被测 Agent、模型 ID 和思考等级组成，所以只有可比的分数才会落在同一条线上。没有标签的记录归入灰色的**未标注**系列。

标签刻意不包含 Agent State 版本：同一个 Agent 在相同模型和思考等级下的历次版本会留在同一条线上，改进正应该在这条线上显现出来。把鼠标悬停在某个点上，可以看到它测的是哪个版本。

### 评估明细

**评估明细**表按从新到旧的顺序列出这个 Benchmark 的评估，列依次是**时间**、**被测 Agent**、**版本**、**模型 ID**、**推理强度**、**分数**、**成本**和**耗时**。还没有评估的 Benchmark 会显示**暂无评估记录**。

点一行，就在对话框里打开这次评估。对话框显示：

- 标签，以及被测 Agent 和它的版本；
- 分数、成本和耗时；
- 这次评估的说明，标题和正文分开展示；
- 逐题表，每行可以展开，查看每次运行的原始结果及其所在的 Session。

在这张表里点一道题，题目对话框会叠在上面打开。

## 就题目或评估问 AI

题目对话框和评估对话框的底部都有**问 AI**。点开是一个表单，问题已经填好，还可以换成其他示例问题。默认问题就是第一个示例，试过别的问题后可以随时换回来。

题目对话框中的示例：

- **解释这道题考什么、怎样才算答好**（默认）
- **评分细则在奖励什么？**
- **为什么有的运行在这道题上分数低？**
- **题干怎样才能更清楚？**

评估对话框中的示例：

- **解释这次评估的结果**（默认）
- **为什么这次分数低？**
- **哪些题最弱、该改什么？**
- **与上一次评估相比变化在哪？**

提示词末尾有一段固定内容，把屏幕上的事实一并交给 Agent：

- 对于题目：`statement/README.md` 和 `rubric/README.md` 的路径，以及最近一次评估里各次运行在这道题上的分数。
- 对于评估：Benchmark id 和目录、评估时间、标签、版本、评估 Runtime、总分和逐题结果、每次运行的 Session id，以及评估说明。

提示词要求 Project 的默认 Agent 读这些文件和 Trace，解释它的发现。Agent 只读取和分析，既不改 Benchmark，也不改被测的 Agent。选择**开始**即可。

## 评估 Agent

评估让一个 Agent 跑完 Benchmark 的每道题，并在这个 Benchmark 的记分板上新增一条带标签的分数。

1. 在 Benchmark 卡片或 Benchmark 页面的页头上，选择**使用**。对话框默认打开**评估**标签页。
2. 在**被测 Agent** 中，选择要评估的 Agent，默认是最近一次评估所测的 Agent。
3. 在**被测 Agent 使用的模型**中，选择被测 Agent 运行所用的模型。预设为它在这个 Benchmark 上最近一次评估所用的模型，没有评估时为 Project 的默认模型。
4. 在**执行评估的 Agent** 中，选择负责运行和打分的 Agent。它需要装有 `agent-evaluation` Skill；没装时对话框会提醒你，按**开始**后也可以为它安装。
5. 可选：修改**评估会话使用的模型**（预设为 Project 的默认模型）、**每题运行次数**（预设为 Benchmark 配置的次数）或**审批模式**，并填写**说明**。
6. 选择**开始**。

这两个模型互不相干。评估会话的模型负责派发、打分和写入记录；被测 Agent 在**被测 Agent 使用的模型**上运行，这个模型写在提示词里，所以修改**评估会话使用的模型**只会换掉会话自己的模型。被测 Agent 的思考等级沿用自己的配置，对话框不会改动。

评估会话是你的一段普通对话；它启动的每个被测会话都是 CLI 会话，按规则归档：它列在[设置 › 存储与备份 › 已归档对话](/settings#已归档对话)中，在那里取消归档后会留在侧边栏。评估完成后，会成为这个 Benchmark **评估明细**表的最新一行。

## 优化 Agent

优化用一种自进化算法（**方法**）改进 Agent。默认方法每次按一个假设改动 Agent，分数严格提高才保留新版本，比较的起点是这个 Agent 在当前 Benchmark 上的基线分。其他方法各自运行同名的 RSI 工具包，见 [RSI 工具包](/self-improvement#rsi-工具包)。

**开始之前**

- 使用默认方法时，这个 Agent 在当前 Benchmark 上已有一次完整的评估。用 AI 创建的 Benchmark 已经为它的被测 Agent 测过一次；其他情况下，先[评估这个 Agent](#评估-agent)。其他方法会自己先测出 Agent 的起点分数。

1. 在 Benchmark 卡片或 Benchmark 页面的页头上，选择**使用**，再切到**优化**标签页。
2. 在**方法**中选择一个工具包。列表在每次打开对话框时从插件库读取，包含 **Agent 自进化**分类里的所有工具包，`default-rsi-toolkit`（Default，试跑 → 反思 → 提升）排在最前；管理员在**插件市场**装上的工具包，下次打开对话框就会出现。字段下方的提示是该工具包自己的简介。插件库里没有工具包时，这一项会写明这一点，标签页按 Default 优化。
3. 在**被测 Agent** 中选择要改进的 Agent，在**被测 Agent 使用的模型**中选择它运行所用的模型（预设方式同**评估**标签页）。使用 Default 时，标签页会显示它在这个模型上当前的基线分和目标分数。
4. 在**执行优化的 Agent** 中，选择实际执行优化的 Agent。它需要装有该方法的 Skill：Default 为 `agent-optimization`，其他方法为该工具包自己的 Skill，即与插件同名的那个（`opro-rsi-toolkit`、`ape-rsi-toolkit`、`ace-rsi-toolkit`、`awm-rsi-toolkit`、`skilladam-rsi-toolkit`、`skillopt-rsi-toolkit`、`openskill-rsi-toolkit` 或 `trace-rsi-toolkit`）；没有同名 Skill 的工具包，取它快速开始预选的 Skill，或它唯一的 Skill。没装时对话框会提醒你，按**开始**后也可以为它安装该工具包。
5. 使用 Default 时，设置**每题运行次数**、**最多轮数**（默认 3）和**目标分数**；目标分数默认是基线分向上取整后加 10，最高 100。使用其他方法时，设置**测试集重复次数**（默认 3）：方法报告的每个 State（基线与最终版本）在它的测试集上完整测几次。
6. 可选：修改**优化会话使用的模型**（预设为 Project 的默认模型）或**审批模式**，并填写**优化重点**。
7. 选择**开始**。

使用 Default 时，达到目标分数优化会提前结束，否则在跑满最多轮数后结束。优化过程中的评估在被测 Agent 使用的模型上运行，思考等级沿用基线记录的等级。每个采纳的版本都会在同一条曲线上添一个点，版本号显示在**版本**列和这个点的悬停提示里。

使用其他方法时，**最多轮数**和**目标分数**会隐藏。提示词把被测 Agent、Benchmark、测试集重复次数和被测 Agent 使用的模型交给该方法的 Skill，其余都由这个 Skill 决定：在哪些数据上训练和测试（在 Train/Test 对上学习的工具包，如 SkillOpt，会从你打开的 Benchmark 找到配对的包）、预算多少、怎样测量、记录什么。**优化重点**里写的内容排在前面，优先于这些默认做法。

> [!WARNING]
> 被测的 Agent 在这个 Benchmark 上还没有被测模型的基线分时，标签页会提示你先到**评估**标签页取得基线分，目标分数也默认为 80。这时仍然可以按**开始**，但使用默认方法时 `agent-optimization` Skill 会停下来，说明它需要基线分。

## 替换 Benchmark

Benchmark 一经创建，题目就冻结了。工作台和它的接口都不能修改题干或评分细则：题目一改，记分板上已有的分数就不再可比。AI 出题过程中的难度校准发生在取得基线分之前，属于创建的一部分。

想换一批题目，就新建一个 Benchmark，再删掉旧的：

1. 打开一道题，选择**问 AI**，选**题干怎样才能更清楚？**，然后选择**开始**。
2. 选择**用 AI 创建**，描述旧的 Benchmark 以及建议的修改。
3. 新 Benchmark 发布后，[删除旧的那个](#删除-benchmark)。

## 删除 Benchmark

Project 的任何成员都能删除 Benchmark，但只能在列表中它的卡片上删除，Benchmark 页面上没有删除入口。只有本服务器上的副本可以删除。

1. 在 Benchmark 卡片上，选择删除图标（**删除 Benchmark**）。
2. 阅读确认提示：它的全部题目和评估记录都将删除，无法恢复。
3. 选择**删除**。

删除前，先等这个 Benchmark 的评估都结束。删除不会停止正在运行的评估，它会接着往 Benchmark 的目录里写：目录会重新出现，但没有 `benchmark_config.toml`，不会出现在列表里，只能手动删除。

> [!NOTE]
> 删掉 `example-benchmark` 或[内置 Benchmark](#内置-benchmark) 同样是最终的：每个只写入一次，此后不再写入，工作台的新版本也不会再写。

## 升级之后

早先版本把一个 Project 的 Benchmark 放在评估中心里，由整个 Project 共有，位于 `agents/system_agent/app/data/benchmark/`（2026 年 11 月之前为 `benchmarks/`）。本版本第一次启动时按 Project 搬一次：

- Benchmark 移进默认 Agent 的工作台数据目录 `agents/default_agent/app/data/benchmark/`，原目录处留一个链接，旧对话里的路径、尚未更新的 Skill 副本和进行中的评估照样能找到它们。默认 Agent 已有同 id 的 Benchmark 时，那一个留在原处，启动日志里记下，下次启动再试。
- 目标目录标记为已写入种子，Project 原本没有的示例与内置 Benchmark 不会补上。
- 仓库检出移进工作台的缓存目录。
- 默认 Agent 没有这个工作台时，为它装上一次；之后再移除，就不会回来。
- 任一 Agent 上的旧版工作台，文件未改动的会换成本插件的版本，并保留停用、侧栏显示与应用中心显示的设置；改动过的保持原样，以「可更新」提示。

每台已连接的机器在自己升级后搬自己的 Benchmark。

## 工作原理

- **存储。** Benchmark 就是工作台数据目录里的一个目录，即 Project 中的 `agents/<agent>/app/data/benchmark/<benchmark>/`，以 Benchmark id 命名。它的清单是 `benchmark_config.toml`，其中还记有包版本和这份副本的来源；每道题都有 `statement/README.md`、`rubric/README.md` 和 `task_config.toml`，分数记在 `scoreboard.yaml` 里。两个文件都由插件的 `@penguinharness/rsi-workbench/format` 读取与写出。见 [Benchmark 存储](/self-improvement#benchmark-存储)。
- **谁来写。** 提示词把 Benchmark 的绝对路径告诉 Agent（`BENCHMARK_DIR`）。工作台所属的 Agent 在 `workspace-write` 下也能写这个目录；其他 Agent 需要完全访问权限，或者以这个目录为 Workspace。
- **缓存。** 内置 Benchmark 的仓库检出放在 `agents/<agent>/app/cache/benchmark/harbor/`：可以重新生成，从不导出。
- **种子。** 工作台加载时，若数据目录里没有 `.seeded` 标记，就把自己的种子逐个复制进来（先暂存再改名到位，已存在的 id 不动），然后写下 `.seeded`。此后不再写入种子。这个标记随数据一起导出。
- **状态。** `benchmark_config.toml` 中的 `status` 决定遮罩：`draft` 显示**构建中**，`failed` 显示**创建失败**，`published` 解除遮罩。清单读不了的 Benchmark 同样遮罩，显示**清单无法读取**，旁边图标的悬停提示说明原因。
- **发起任务。** 页面先向工作台的处理器取提示词（`POST …/prompt`），检查 Agent 的 Skill，以审批模式与模型在该 Agent 上新建对话（`POST /api/projects/:projectId/agents/:agentId/sessions`），把提示词放在 `[use_skills]` 块之后发出（`POST /api/sessions/:sessionId/tasks`），再把任务记到处理器（`POST …/tasks`）。这些都是 Web App 自己的接口，以你的登录身份调用，所以对话的来源是 `user`。
- **用 AI 创建。** 提示词的固定结尾把被测 Agent 的 id、期望的基线分和 Pilot 迭代上限交给 `benchmark-design` Skill，并要求取得基线分。
- **手动创建。** 处理器按 Skill 读取的目录结构，把表单内容写入磁盘（`POST …/benchmarks`），状态为 `published`。
- **导入。** 上传的 zip 交给 `POST …/benchmarks/archive`，处理器检查后把包写入该目录下的 `<id>/`，清单写明 `id`，来源记为 `zip` 并带导入时间，记分板为空；版本保持包里的值，包里没有就仍不带版本。`.jobs/` 里有还没有 `result.json` 的 trial，或有为 trial 打包的被测 Agent State（`*.agent-state.tar.gz`）时，说明评估仍在运行，覆盖会以 `409` `benchmark_busy` 拒绝。Agent 从仓库导入时，直接将清单和题目复制到提示词写明的目录，新建空记分板并记录 `git` 来源；文件布局见 `benchmark-design` Skill 的 `reference/package.md`。
- **导出。** `GET …/benchmarks/:id/archive` 把已发布 Benchmark 的 `benchmark_config.toml` 与题目打成 zip。
- **评估。** 提示词要求通过自行派生的 `agent-evaluation` 子 Agent，在提示词点名的 provider 与模型上跑完完整的 Case × runs 矩阵，这个模型不一定是会话自己的。每条结果报告的 Agent、模型和思考等级都必须一致，最后只向 `scoreboard.yaml` 追加一条带标签的评估。被测的 Agent 和 Benchmark 都保持不变。
- **优化。** 使用 Default 时，提示词的固定结尾把被测 Agent、Benchmark、每题运行次数、被测模型、目标分数和最多轮数交给 `agent-optimization`；使用其他方法时，交给该方法的 Skill 的是被测 Agent、Benchmark、测试集重复次数和被测模型，运行协议与预算由 Skill 自定。**方法**列表与插件库 Agent 自进化分类的插件一一对应。
- **删除。** 处理器整目录删除（`DELETE …/benchmarks/:id`）。评估还在运行时删除 Benchmark，可能留下一个目录，因为运行中的评估还在往里写。这个目录没有 `benchmark_config.toml`，不会出现在列表里，可以手动删除。
- **接口。** 上文的 `…` 即工作台的接口 `/api/projects/:projectId/agents/:agentId/workbenches/benchmark/api`，Project 的任何成员都可以调用。见服务端 API 的 [Benchmark](/server-api#benchmark)。
- **内置 Benchmark。** 它们的清单与普通 Benchmark 无异，来源为 `builtin`，`data_url` 指向任务所在的仓库；每道题的题干写明任务在该仓库固定提交下的文件夹，并链接仓库里的运行规则与共用适配器，`agent-evaluation` Skill 与 RSI 工具包的评测参考都照此运行。`agent-evaluation` 的 `reference/harbor.md` 只补充 PenguinHarness 需要的部分：检出放在哪里、运行哪份 Agent State、trial 如何折算成分数。
