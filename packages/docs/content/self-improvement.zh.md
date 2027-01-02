---
title: 自我进化
description: Skill 如何构建 Benchmark 并给 Agent 打分，以及优化如何只保留在留出案例上也更好的改动；每个版本都有快照，每个分数都能追溯。另有运行其他自进化算法的 RSI 工具包。
---

PenguinHarness 的自我进化是一个循环：为 Agent 构建 Benchmark，在上面给 Agent 打分，修改 Agent，只有在留出案例上也更好才保留改动。循环由 Skill 编排普通的 Agent 机制：评估是普通的 Session，优化是普通的文件编辑，每个结果都是 Project 里的文件。留出案例、评测与取舍由自进化工作台完成。

构建 Benchmark 和优化 Agent 分别在两个独立的顶层 Session 中运行，每一次单独的评估则通过内置的 `run_subagent` 工具委派出去。顶层 Prompt 提供这次任务的设定：Agent、Benchmark、要考察的能力、分数和轮数。其余一切都由 Skill 负责：调用关系、校准、Freeze、结果协议、修复、回滚和汇报。

这个循环就是 Default RSI Toolkit；其他自进化算法见 [RSI 工具包](#rsi-工具包)。

## 角色

| 角色 | Skill | 运行方式 | 职责 |
| --- | --- | --- | --- |
| Builder | 先 `agent-initialization`，后 `benchmark-design` | 一个顶层 Session | 搭建 Agent，然后编写并校准一个包含多道题目的 Benchmark，记录基线 |
| Target Agent | — | 每次运行一个全新的顶层 Session | 被评估或被优化的 Agent，只在自己隔离的 Workspace 里工作 |
| Evaluator | `agent-evaluation` | 通过 `run_subagent` 创建的叶子子 Agent | 让 Target Agent 在一道题目上运行一次，并为这次运行打分 |
| Optimizer | `agent-optimization` | 另一个独立的顶层 Session | 依据 Benchmark 的练习案例，写出对 Target Agent 的改动 |

没有为这些角色专门预留的内置 Agent：每个角色就是一个 Skill。循环本身 `agent-optimization` 就是 `default-rsi-toolkit` 插件（Default RSI Toolkit），它经由 `rsi-workbench` 插件（自进化工作台）测量，后者包含 `benchmark-design` 与 `agent-evaluation`；`agent-initialization` 随 `agent-development` 提供。四者都是预装的。在 Web App 界面里，Target Agent 叫作**被测智能体**。

### 角色之间的调用

1. Builder 通过 `run_subagent` 并行下发完整的 Case × runs 矩阵：矩阵中的每一格对应一个 Evaluator，并要求它使用 `agent-evaluation`。优化时由工作台自己下发，每一格开一个对话。
2. 每个 Evaluator 用 Penguin CLI 启动一次 Target Agent：开一个全新的顶层 Session，在 Target Agent 的 `workspaces/` 目录下建一个专属 Workspace，并以绝对路径传入。`penguin run` 创建的每个 Session 都是 CLI 会话，所以每个被测会话都按规则归档，不会混进这个 Agent 的活跃对话：Web App 把它列在[设置 › 已归档对话](/settings#已归档对话)中并标为 CLI，在那里取消归档后它会留在侧边栏。Evaluator 自己的 Session 是普通的子 Agent Session，从派生它的那段对话的智能体面板打开。
3. Target Agent 运行结束后，Evaluator 按评分细则为这次运行打分，返回一条协议结果：分数、成本、耗时和被测会话 id。Evaluator 不改动任何 Agent 或 Benchmark，也从不写 `scoreboard.yaml`。
4. 调用方核对完整的矩阵后写下结果：Builder 写入 `scoreboard.yaml`，工作台写入 `optimizations.json`。

两种调用方都会先确认 Evaluator 的完整响应是纯协议 YAML，然后才读取其中的状态或分数。格式不合规时，由同一个 Evaluator 基于已有结果重发，不重新运行 Target Agent。

## 信息隔离

被测的 Agent 看不到评分方式，分数才有意义。因此每个角色读取的是 Benchmark 的不同部分：

| 角色 | 读取 | 不读取 |
| --- | --- | --- |
| Target Agent | 全新 Workspace 里题目 `statement/` 的副本，以及自己的 Agent State | 评分细则：它从不进入这个 Workspace，路径也不会告诉 Target Agent |
| Evaluator | 题干、评分细则、Target Agent 的 State，以及本次运行的 Workspace 和 Trace | 其他 Agent、Project 的密钥、无关的 Workspace 或 Trace |
| Optimizer | 练习案例及其评分细则与正确答案、Target Agent 在这些题目上的对话，以及它的 State | 留出案例及其答案、对话与单题得分、Benchmark 的目录、其他 Agent，以及 Project 的密钥 |
| Builder | 整个 Benchmark（包括它自己写的评分细则）、Target Agent 的 State，以及被测 Trace | Evaluator 的 State、Workspace 或 Trace、其他 Agent，以及 Project 的密钥 |

Evaluator 返回的结果里不含评分细则的内容、Gold、逐项得分和评分理由。新增或修改的题目下发之前，Builder 先做泄题检查：任何公开文件都不得泄露 Gold、私有评分条件，或能指向预期解法的提示。优化时，留出案例的结果只有工作台读取。

> [!WARNING]
> 信息隔离靠的是 Skill 指令和可审计的 Trace，不是沙箱。这里没有文件系统沙箱、文件权限或工具限制来阻止 Agent 读取评分细则：Target Agent 以 `--approve allow-all` 运行，只是它的 Workspace 里没有评分细则；其他角色能读什么，则由 Skill 规定。Agent 的每一次工具调用都记在它的 Trace 里，违规事后可以查出来。Project 成员也能在 Web App 里查看所有评分细则。

## 构建 Benchmark

第一个顶层 Session 负责创建 Agent 和它的能力评估。Builder 先执行 `agent-initialization`，再执行 `benchmark-design`，拿到的输入是 Target Agent、要考察的能力、期望的基线分数和 Pilot 迭代上限。

评估 Runtime 在第一次 Pilot 之前就固定下来。用户指定的 `(provider, model_id)` 模型对优先；没有指定时，沿用 Builder Session 的模型对。思考等级取自 Target Agent 的 `model.thinking_level`，字段缺失时为 `medium`。校准时每道题目总是只运行一次，所以 Builder 的 `runs` 固定为 1。

### 设计题目

评估契约和私有标准必须清楚且固定，公开的题干却不必唯一确定 Gold。Benchmark 可以使用不完整的公开信息、相互冲突的信号和固定的私有决策标准，前提是这个标准表达的是可复用的策略、优先级或推断边界，而且不会在看到本次运行的答案之后再改。

大部分分数应落在这样的决策或简洁产物上：预期行为与看似合理的捷径在这里会得出不同的结果。格式、证据罗列和分析完整度不应构成偏高的保底分。

每道新增或修改过的题目在首次下发之前，Builder 都要检查一遍：

- 题干内部自洽；
- 评分细则与当前题干、固定的私有标准一致；
- 每个评分项所依赖的前提，要么已经定义，要么已经提供，要么明确属于私有标准。

这项检查不要求公开材料足以还原私有标准。Freeze 之前，Builder 还要对所有题目完整检查一遍。

### 校准难度

每一轮 **Pilot**（试测迭代）中，每道题目恰好运行一次。Builder 可以在 Pilot 1 之前就写好完整的初始题目集，之后的某一轮迭代也可以同时打磨多道题目或多个难度维度。

每次下发校准之前，Builder 先预测三件事：Trace 中观察到的策略会得出什么结果，预期行为会得出什么不同的结果，以及会影响多大范围的分数。再加一条模型可以直接照做的公开规则、例外、来源或检查项，并不会自动让题目变难。如果两种策略仍会得到相同的计分结果，Builder 就换一种打磨方式。

### 冻结基线

期望的基线分数是目标，不是门槛：

- 有效的 Pilot 达到期望分数，就可以提前 **Freeze**（冻结）。
- 否则 Builder 跑完设定数量的有效 Pilot 迭代，冻结得分最低的有效版本。期间它只把当前得分最低的有效版本及其完整结果留作临时副本。

最终的一致性检查通过后，Builder 把选中那次 Pilot 的单次运行结果直接记为 **Formal Baseline**（正式基线），不重跑，也不补跑其他运行。随后删掉临时副本和其他校准用的脚手架。

没达到期望分数不会让 Benchmark 作废。发布门槛固定为 85 分：Formal Baseline 低于 85 就发布。只有两种情况 `benchmark-design` 才报告 `calibration_failed`：没有任何可冻结的有效 Pilot 结果，或者到了迭代上限，所有有效版本的得分仍不低于 85。

## 优化 Agent

Benchmark 为 `published` 后，由第二个顶层 Session 在它上面改进 Agent，不需要先有基线。分工是：Optimizer 按 `agent-optimization` 写改动；划分题目、评测、取舍与还原由自进化工作台完成。

### 留出案例

在哪些题目上调优，哪些题目的分数就会提高，不论 Agent 是否真的更会做这件事。所以在改动任何东西之前，工作台先留出约一半题目。划分按固定规则进行，写进这次运行的记录；练习过的题目在以后的运行中也不会变成留出案例。Optimizer 拿到另一半，即**练习案例**的副本，连同评分细则、正确答案和 Agent 在这些题目上的对话。它不知道哪些题目被留出，也不知道任何一道留出案例的得分。

### 一次运行

1. 在练习案例上测现行版本。
2. 第一个 Candidate（候选版本）是把练习案例与正确答案写进 `AGENTS.md` 的 Agent，内容较长时写进 `past-cases` Skill。题目没有可以写下的正确答案时跳过这一步。带着答案的 Agent 只会背书，所以此后练习分都分两半测，每一半都不带自己的答案。
3. 然后是 Optimizer 自己的改动，每轮一个：`AGENTS.md` 中的指引、Agent 自有的一个专项 Skill，或 `system_config.yaml` 中的各项上限。在练习案例上没有领先的改动当即撤销，领先的则成为下一个改动的基础。`system_prompt`、`model.thinking_level` 与 Benchmark 从不改动。
4. 留出案例最多验收两次：一次给第一个 Candidate，一次在最后给改动中最好的版本。

Agent 答不出时，可能会搜索磁盘并找到 Benchmark 的答案。对话里出现这种情况的测试作废重测；连续三次都如此则按答错计，报告会写明发生了几次。

运行期间，Agent 处在正在测量的那个版本。这段时间不要修改它：它的 `AGENTS.md`、Skill 与 `system_config.yaml` 在结束时会被还原。此时与它新开的对话，用的是当时的版本。

### 采纳什么

三条都满足才采纳：练习案例上领先；留出案例上得分更高；这样大的领先，100 次里至多 20 次出自运气。最后一条由配对符号翻转检验对每个答案算出，新旧版本在同样的题目上跑同样多遍。否则 `AGENTS.md`、`skills/` 与 `system_config.yaml` 逐字节还原。

报告给出留出案例上的前后得分、这样的领先有多常只是运气，以及 Agent 改了什么；或者说明没有找到更好的版本。遇到新案例时，提升通常比留出案例上的得分显示的小。报告由工作台书写，Optimizer 没有见过留出案例，只负责转述。练习分从不当作结果。运行记入 Benchmark 的 `optimizations.json`，并显示在它的页面上；`scoreboard.yaml` 不增加任何记录。

### 需要多少题目

检验至少要有 10 个留出的答案。这相当于约 20 道题；如果每道题含许多各有正确答案的独立小题（例如一批待分类的消息），每个小题各算一个，题目可以更少。不足时仍可在全部题目上优化，但报告会说明没有经过检验，分数来自它练习过的题目。

题目越多，两种错误都越少。下面是每题 3 次运行、只验收一次时的模拟结果：

| 题目数 | 差 5 分的版本被采纳 | 没有变化的版本被采纳 | 好 10 分的版本被采纳 |
| --- | --- | --- | --- |
| 20 | 10% | 16% | 36% |
| 50 | 7% | 17% | 52% |
| 100 | 4% | 17% | 70% |

在同一个 Benchmark 上反复运行，这些机会会累加，所以两次运行之间请加入新题目。

### 提前停下的运行

你停止对话后，不再进行任何评测。对话先于运行结束时，工作台提醒一次，之后自行收尾。服务重启后，运行在下次加载时关闭。无论哪种情况，Agent 都停在最后采纳的版本，运行也都有报告。

## RSI 工具包

RSI（Recursive Self-Improvement，递归自我进化）正是本页讲的事：模型固定不动，Agent 依据自己实测的结果改进自己的 Harness——提示词、Skill、工具与钩子。每一种自进化算法都以一个 **RSI 工具包**发布，也就是插件库 **Agent 自进化**分类里的一个插件。上文的循环就是 **Default RSI Toolkit**（`default-rsi-toolkit`）；另外八个工具包各实现一种已发表的算法，并声明适配差异，各带一个与插件同名的 Skill：

- **OPRO**（`opro-rsi-toolkit`），出自 [Large Language Models as Optimizers](https://arxiv.org/abs/2309.03409)（Yang 等，2023）：优化器依据历史指令与分数提出新指令，每个候选都在冻结的 Benchmark 上测量，保留得分最高的指令。
- **APE**（`ape-rsi-toolkit`），出自 [Large Language Models are Human-Level Prompt Engineers](https://arxiv.org/abs/2211.01910)（Zhou 等，2022）：不迭代、一次完成，提议者从输入 / 输出示例归纳候选指令，每个候选都测量一遍，保留最优者。
- **ACE**（`ace-rsi-toolkit`），出自 [Agentic Context Engineering](https://arxiv.org/abs/2510.04618)（Zhang 等，2025），采用其顺序离线算法：Reflector 逐条阅读训练 Trace，Curator 把教训并入 Agent 每次任务前都会读的规则手册（playbook），最终的手册在冻结的 Benchmark 上测量。
- **AWM**（`awm-rsi-toolkit`），出自 [Agent Workflow Memory](https://arxiv.org/abs/2409.07429)（Wang 等，2024）：从成功轨迹归纳工作流并存入 Agent 的记忆，可以在线（训练流）或离线（给定经验）进行，冻结后在 Benchmark 上测试。
- **[SkillAdam](https://arxiv.org/abs/2609.08944)**（`skilladam-rsi-toolkit`）：持续更新问题记录，按评分变化调整 Skill 编辑预算。
- **[SkillOpt](https://arxiv.org/abs/2605.23904)**（`skillopt-rsi-toolkit`）：限制文本编辑幅度，按评分筛选候选，并在训练轮次之间总结经验。无独立验证集时，复用全部或指定部分 Train 筛选候选，仍保留全部 Train 参与学习。
- **[OpenSkill](https://arxiv.org/abs/2606.06741)**（`openskill-rsi-toolkit`）：先通过外部检索与独立虚拟验证构建技能，再评测冻结的 State。
- **TRACE** （`trace-rsi-toolkit`），出自 [TRACE](https://arxiv.org/abs/2608.22793)（Wu 等，2026）：入口 Skill 负责外层调度，训练参考文件作为独立的 Curator Skill 安装到容器内。外层 Agent 通过 Harbor 启动训练，Curator 从新 Actor 子会话的轨迹初始化、修订模块化技能库。默认每题每批两次、演化两轮；训练完成后，按完整训练均分选择一版有效技能库，平分选更早阶段，冻结后按指定的评测计划与无 Skill 基线进行对比评测。这是实验采用的版本选择规则，测试反馈不参与选版。评测遵循已发布的连续训练契约，按完整测试重复的均分计算平均数与样本标准差；做题时的技能选择依赖指令执行，已读取的正文保留在历史中，不宣称复现论文的逐轮上下文替换。

OPRO 与 APE 各自带一个小型演示任务：只要提出来，Skill 会先新建一个 Agent 和一套 6 题的 Benchmark 再开始。每个 Skill 都写明论文的默认参数和一档更小的冒烟预算；除非你要求，它从不按论文的完整预算运行。

工具包之间互不依赖，也不依赖 `default-rsi-toolkit`，任何一个单独安装即可运行。OPRO、APE、ACE 和 AWM 在被测 Agent 里自行初始化学习槽：一个 Agent 自有的 Skill，存放方法学到的内容（指令、规则手册、工作流或模块化技能库），再在它的 `AGENTS.md` 里加一行固定指令，要求它开始任务前先读这个 Skill。方法的循环只改这个 Skill 存放的内容。最终 Benchmark 评测遵循工具包自带的 `references/evaluation.md`，写入现有记分板格式。OPRO、APE、ACE 和 AWM 共用通用单格评测协议；连续训练工具包分别说明训练启动、产物交接与独立测试流程。内置 Benchmark 的题目按题干的 **How this case is run** 一节运行，与 `agent-evaluation` 一致。

OPRO、APE、ACE 和 AWM 测量的每个候选都取一个新的 Agent State `version`。每个版本在被改动之前先打快照；运行结束时停在方法选定的版本上。这些评估照常写入 `scoreboard.yaml`，标签规则不变，因此同一个 Agent 在同一模型与思考等级下的默认循环与 OPRO 共用图表上的一条线：各点的版本号区分它们，每条评估的摘要标题写明所用的方法。在 Web App 中，用自进化工作台**优化**标签页的**方法**字段选择工具包，见[自进化工作台](/self-evolution-workbench#优化-agent)。

## 复现的 Benchmark

复现一个已发表的 benchmark 不是工具包的事。复现的 Benchmark 是公开仓库 [penguin-harness-benchmark](https://github.com/Prism-Shadow/penguin-harness-benchmark) 中 `packages/<id>/` 下的一个包，经导入进入自进化工作台：让 Agent 导入这个包的文件夹，副本会记下它来自哪个提交（来源为 `git`，见[清单](#清单)）。导入流程属于 `benchmark-design` Skill（`reference/package.md`「Importing a package」一节）：固定提交、读完每个文件、把配对的 train / test 包一并带入、核对副本，并在运行任何东西之前先提议一题的冒烟探测。运行它的特殊流程写在 Benchmark 自身，即各题题干的 **How this case is run** 一节和仓库的 README，从不写进插件或 Skill，因此每个 RSI 工具包都以同样的方式运行它。内置 Benchmark（Sec A 到 Sec E 与 GDPevo 的各对）就是这样的复现，由工作台在首次加载时写入它的数据目录。

## 从 Web App 发起

[自进化工作台](/self-evolution-workbench)不需要手写 Prompt，就能启动同样的两个顶层 Session。它的表单写好请求，按**开始**即在你的一个新对话中立即发出，并选好对应的 Skill，审批方式取表单所选的审批模式。表单从不选择 Target Agent 的评估 Runtime。具体步骤见[自进化工作台](/self-evolution-workbench)。

## Benchmark 存储

Benchmark 属于它所在的自进化工作台：每个装有该工作台的 Agent 都把自己的 Benchmark 存放在这个工作台的数据目录 `<root>/projects/<project>/agents/<agent>/app/data/benchmark/<id>/` 中，默认 Agent 的即 `agents/default_agent/app/data/benchmark/`。移除工作台即删除它们，导出 Agent 时带上工作台数据即一并带走。工作台的提示词会把这个目录告诉 Agent（`BENCHMARK_DIR`）；请求没有写明时，指默认 Agent 的目录。在 Project 内，Benchmark 与 Agent 是平级关系，谁也不隶属于谁：一个 Benchmark 可以评估多个 Agent，一个 Agent 也可以接受多个 Benchmark 的评估。因此 `benchmark_config.toml` 不记录任何 Agent，被测的 Agent 记在每一条评估上。

早先版本把一个 Project 的 Benchmark 放在 `agents/system_agent/app/data/benchmark/`（2026 年 11 月之前为 `benchmarks/`）。本版本第一次启动时把它们移进默认 Agent 的目录，并在原目录处留一个链接，见[升级之后](/self-evolution-workbench#升级之后)。

```text
<project>/agents/<agent>/app/data/benchmark/<id>/
├── benchmark_config.toml       # the manifest: id, title, description, description_zh, version, status, runs (Builder runs is fixed at 1), [origin]
├── <case-id>/
│   ├── statement/              # the task given to the Target Agent
│   ├── rubric/                 # private scoring rubric, isolated from the Target Agent
│   └── task_config.toml        # 任务元信息和可选资源预算
├── scoreboard.yaml             # evaluation records (current format)
└── optimizations.json          # 每次默认方法优化的结论
```

`rubric/` 与 `statement/` 刻意分开存放：Target Agent 只拿到题干，永远拿不到评分细则。

有 `benchmark_config.toml` 的目录才算 Benchmark：数据目录中缺少这个文件的目录不会列出。从未评估过的 Benchmark 照样有清单，照常列出。评估还在运行时删除 Benchmark，会留下这样一个没有清单的目录，因为运行中的评估还在往原来的路径里写；这种残留目录可以放心手动删除。

### 清单

`benchmark_config.toml` 描述一个 Benchmark，就像 `package.json` 描述一个插件。它与 `scoreboard.yaml` 都由 `@penguinharness/rsi-workbench/format` 读取与写出：

```toml
id = "report-writing-v1"
title = "Report writing"
description = "Hard cases for the report writer"
description_zh = "给报告撰写者的难题"
version = "2026.10.09.1"
status = "published"
runs = 1

[origin]
kind = "agent"
```

| 键 | 取值 |
| --- | --- |
| `id` | 目录名。`id` 与所在目录不符的清单不会被读取 |
| `title`、`description` | 标题（缺省时以目录名代替）和可选的描述；由服务端写入时分别不超过 200 和 2,000 个字符 |
| `title_zh` | 可选的中文标题，导入和保存时保留 |
| `description_zh` | 可选：中文描述，中文界面下代替 `description` 显示，与插件的 `description_zh` 一样；长度限制相同 |
| `version` | Benchmark 包使用 `"x.y.z"`，也接受原有日期版本 `"YYYY.MM.DD.N"` |
| `last_update` | 包的更新时间，使用 ISO 8601 格式 |
| `[author]` | 包作者：`name`，以及选填的 `email` 和 `homepage` |
| `data_url` | 选填：存放任务数据的仓库的 http(s) 链接，内置 Benchmark 都写有这一项 |
| `references` | 选填：Benchmark 所依据工作的 http(s) 链接列表 |
| `status` | `draft`、`published` 或 `failed`，见 [Benchmark 状态](#benchmark-状态) |
| `runs` | 每题运行次数，正整数，缺省为 1；由服务端写入时不超过 1,000 |
| `[origin]` | 这份副本的来源，记在 `kind` 里：`builtin`（由工作台写入的种子）、`manual`（手动创建表单）、`agent`（由 `benchmark-design` 写入）、`git`（Agent 从仓库文件夹导入：带 `url`、解析到的 40 位提交 `ref`、`path` 与 `imported_at`）或 `zip`（上传的包：带 `imported_at`） |

`id`、`version` 与 `[origin]` 是本版本新增的键，读取时都可以省略。早先版本写下的清单一个都没有，照原样读取：以目录名为 id，没有版本，也没有来源。没有任何东西改写它，也不需要手动处理。`id`、`version` 或 `[origin]` 出现了却不合规，清单就读不了（见 [Benchmark 状态](#benchmark-状态)）。早先版本读到本版本写下的清单时，会忽略它不认识的键。

Benchmark 包使用 `x.y.z` 版本，导入时保留原值。本地创建的 Benchmark 从当天的 `.1` 开始，同一天的下一次修订取下一个序号；`benchmark-design` 每次改题或改 `status` 都会递增版本。Benchmark 页面在目录路径旁显示它的版本。

[Community RFC-0001](https://github.com/Prism-Shadow/penguin-harness-community/blob/main/rfcs/RFC-0001-benchmark.zh.md) 规定了仓库提交所需的元信息。已有 Project 的清单缺少新字段时仍可读取。

Benchmark 的**包**是 `benchmark_config.toml` 加上各题目录。`scoreboard.yaml`、`optimizations.json`、`.jobs/` 下的 trial、其他以点开头的条目和符号链接都属于这块磁盘上的副本，永远不属于包。原始大文件同样不进包：题干以固定提交的仓库链接引用它们，内置 Benchmark 的题干就是这样写的。内置 Benchmark 另以同一格式发布在公开仓库 Prism-Shadow/penguin-harness-benchmark 的 `packages/` 下。

### Benchmark 状态

`status` 表示 Benchmark 是否已经完成：

| 状态 | 何时设置 | 在 Web App 中 |
| --- | --- | --- |
| `draft` | `benchmark-design` 还在编写题目、校准难度 | 遮罩显示：不能**使用**，也没有详情页 |
| `published` | Formal Baseline 已经记录 | 可以使用 |
| `failed` | `benchmark-design` 报告了 `calibration_failed` | 遮罩显示为创建失败，并提示删除后重新创建 |

`failed` 的 Benchmark 不能使用。手动创建的 Benchmark、内置示例和内置 Benchmark 一开始就是 `published`。清单里没有这个键，或者取值既不是 `draft` 也不是 `failed`，都按 `published` 读取。清单不可用（不是合法的 TOML、`id` 与所在目录不符，或 `version`、`[origin]` 不合规）的 Benchmark 仍以目录名列出，按 `failed` 处理：自进化工作台把它遮罩并说明原因，修好文件之前不能使用。

### 评估记录

`scoreboard.yaml` 里的每条评估记录都带时间戳，并包含：

- `agent_id`：这次评估测试的 Agent。它与 `model_id`、`thinking_level` 一起组成这条记录的**标签**。趋势图以时间为横轴、分数为纵轴，每个标签画一条线，只有同一标签下的分数才可比。Agent State 的 `version` 不属于标签：同一个 Agent 在同一 Runtime 下的历次版本，正是这张图要展示的趋势，所以它们共用一条线，每个点的悬停提示里写着对应的版本。评估记录还不带 Agent 的时期写下的记录，读作未标注，归入图表的灰色系列。
- 评估 Runtime：`provider`、`model_id` 和 `thinking_level`。对于基线，用户指定的 `(provider, model_id)` 模型对优先，否则沿用 Builder Session 的模型对；自进化工作台**评估**标签页发起的评估用**被测智能体使用的模型**选定的模型对，由提示词带上。`thinking_level` 从 Target Agent 的配置读取，不依赖 Trace 元数据。
- `summary_title` 和 `summary`：这一轮的结论和下一轮的假设。
- 由模型写入的分数、成本和耗时平均值。题目级的值是各次运行的平均，评估级的值是各道题目的平均。单次运行的成本保留记录时的精度。成本平均值忽略 `null`，只有所有参与计算的成本都未知时才为 `null`。分数保留两位小数，成本平均值保留六位小数，`duration_ms` 为整数。
- 每道题目的逐次运行明细：每次运行记录 `score`、`cost`、`duration_ms` 和 `session_id`。

每次运行和每道题目都以 100 分为满分，所以记分板条目不带 `max_score`。服务端和 Web App 直接信任已存储的平均值，既不重算，也不交叉核对。旧格式的记分板不迁移，也不回填。

### 示例 Benchmark

工作台会在它的数据目录里写入一个示例 Benchmark `example-benchmark`。它的三条示例评估都标注为 `agent_id: default_agent`，所以评估页面开箱就有数据。整个目录随时可以删除或替换。

示例与内置 Benchmark 以一个归档 `seeds.json.gz.b64` 随工作台目录分发，每个只写入数据目录一次。每次加载时，工作台比较归档的种子集合版本与数据目录的 `.seeded` 标记——标记记着上次写入时的集合版本与写过的全部种子 id。归档较新时，标记里没有的种子先写进 `.seeding/` 下的临时目录，再改名就位；目录已存在的 id 直接跳过、从不往里写；然后改写标记。有种子写入失败时标记保持原样，下次加载再试。因此删掉的种子不会再出现，已有的 Benchmark 不会被覆盖，工作台后续版本新增的种子仍会写入；已有种子的新版本只在它的卡片上提示，应用后替换这个 Benchmark 及其评估记录。这个标记随工作台数据一起导出。归档之前的标记（0.2.0 工作台写下的，以及升级时把早先版本的 Benchmark 移进来的迁移写下的）按「已写入 0.2.0 的种子」读，所以升级上来的 Project 不会再得到其中任何一个。

## 快照与版本

`system_config.yaml` 中的 `version` 字段是 Agent State 的版本号。优化给每个 Candidate 下一个未用过的号码，结束时 Agent 停在最后采纳的版本。

优化采纳新版本时，把起始版本存为 `<agent>/snapshots/v<version>.tar.gz`，即不含 Vault（`.vault.toml`）的 `agent_state/` 归档，密钥永远不会进入快照。同一版本已有的快照从不覆盖。没有采纳的 Candidate 不留下任何东西：恢复原来的文件和版本号，并删除它新建的文件。

用包覆盖 Agent（见[导出和导入 Agent](/agents#导出和导入-agent)）只有 Project owner 能做。它替换 Agent State 中包所带的部分（包里没有的部件沿用现有内容），版本号取包内的 `version`，并保留当前的 Vault。导入之前，当前 State 会重新打包成一个单独的备份 `<agent>/snapshots/import-backup-v<version>-<time>-<random>.tar.gz`，从不覆盖已有文件，也不属于 `v<version>.tar.gz` 快照：同一版本的旧快照既不会被沿用，也不会被覆盖。工作台的版本历史位于 Agent State 之外，导入不会改动它。以新 id 导入时新建 Agent，以包内的状态和版本起步，不写备份。

zip 包不能含任何链接。`.tar.gz` 包只有在 `agent_state/` 是真实目录、且其中所有符号链接都解析在 `agent_state/` 之内时才会被接受；链接指向 `agent_state/` 之外或指向不存在目标的包，以及 `system_config.yaml` 无法读取的包，都会被拒绝。导入时若现行 Vault 无法读取，则在触碰 State 之前停止。替换失败且无法恢复原 State 时，原 State 与 Vault 保留在该 Agent 目录下的导入暂存目录中，服务端日志会给出其路径。

## 可审计性

- 每次 Evaluator 运行和每个被测会话，都是带完整 Trace 的普通 Session。
- 记分板记录通过 `session_id` 关联到对应的被测会话，见 [Session 与 Trace](/sessions-and-traces)。
- 自进化工作台的页面是这些文件的只读视图。趋势图只显示分数；评估明细表把被测 Agent、模型 ID 和推理强度分列显示。见[自进化工作台](/self-evolution-workbench)。

每一个分数都能追溯到产生它的那次运行。

## 相关 Skill

| Skill | 插件 | 用途 |
| --- | --- | --- |
| `agent-initialization` | `agent-development` | 把需求变成可用的 Agent：编写它的 `AGENTS.md`，安装它需要的 Skill |
| `benchmark-design` | `rsi-workbench` | 设计并校准包含多道题目的能力 Benchmark |
| `agent-evaluation` | `rsi-workbench` | 隔离地运行一道 Benchmark 题目一次，并为这次运行打分 |
| `agent-optimization` | `default-rsi-toolkit` | 根据 Benchmark 的结果改进 Agent |
| `opro-rsi-toolkit` | `opro-rsi-toolkit` | 运行 OPRO：依据历史分数优化指令 |
| `ape-rsi-toolkit` | `ape-rsi-toolkit` | 运行 APE：从输入 / 输出示例归纳指令 |
| `ace-rsi-toolkit` | `ace-rsi-toolkit` | 运行 ACE：从训练 Trace 进化规则手册 |
| `awm-rsi-toolkit` | `awm-rsi-toolkit` | 运行 AWM：从成功轨迹归纳工作流 |
| `skilladam-rsi-toolkit` | `skilladam-rsi-toolkit` | SkillAdam RSI 工具包：根据执行反馈迭代技能。 |
| `skillopt-rsi-toolkit` | `skillopt-rsi-toolkit` | SkillOpt RSI 工具包：限制编辑幅度，按评分选择技能。 |
| `openskill-rsi-toolkit` | `openskill-rsi-toolkit` | OpenSkill RSI 工具包：通过检索与虚拟测试学习技能。 |
| `trace-rsi-toolkit` | `trace-rsi-toolkit` | 运行 TRACE：对比轨迹演化技能库，评测冻结后的技能 |

Skill 如何组织和安装，见[技能与插件](/skills)。
