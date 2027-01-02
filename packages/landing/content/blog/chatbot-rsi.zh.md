---
title: "让 6 个 Agent 自动做研究：1 小时从零进化出离线中文对话机器人"
date: 2026-12-14
category: practice
author: Chatbot-RSI Research Team
excerpt: "人只定目标与门禁，6 个编码 Agent 在 PenguinHarness 中无人值守跑完 34 轮「提假设—改代码—零回归验证—写报告」闭环，从 0 进化出一个纯 Python 标准库的离线中文对话机器人。"
---

> **用户**　距离研究生英语和政治考试只剩最后七天了，手头还有四套政治大题没背熟，但我只要熬夜过十二点第二天做英语阅读就头晕眼花，这最后一周该怎么排时间？
>
> **第 6 轮候选版**　一个星期有七天，从星期一到星期日。

这是 [Chatbot-RSI](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi) 第 6 轮的一条真实回复。负责常识问答的 Agent 刚补完一批规则，一口气多答对了 5 道新题，总分从 20 涨到 24——却顺手把这道原本答对的复习计划题抢答成了常识题。系统把这次修改整个撤回，并把失分记录写进笔记。三轮之后，这个 Agent 自己读了上次的教训，加了一条避让判断，把 5 道新题稳稳拿了回来。

在之前的 [GDPEVO 自进化实验](/blog/gdpevo-self-evolution/)里，Agent 根据反馈迭代的是技能文档 `SKILL.md`。受 Hugging Face [PyBot 实验](https://huggingfaceswarms-scaling-swarms.hf.space/)启发，这一次我们把进化对象换成了可执行源码，并加了一道更硬的约束：**大模型只在开发期写代码，交卷后彻底断网、零模型调用，程序只靠 CPU 和 Python 标准库离线作答。**

在这场实验里，人的角色从「写规则」变成了「定目标、封考题、守门禁」。我们只在 PenguinHarness 中给出一份研究目标，6 个运行 `deepseek-flash` 的编码 Agent 在约 1 小时内无人值守完成了 34 轮自动研究（260 次模型请求），把一个 0 分空壳 `B0` 演进成 26 个文件、2,612 行的离线程序：240 道公开开发题通过 **130 道（54.2%）**，封存到最后的 96 道独立测试题通过 **34 道（35.4%）**。

真正有意思的不只是分数本身，而是这 1 小时里发生了什么：Agent 如何在没有人工干预的情况下自己提假设、从撤回里吸取教训、在第 22 轮撞上泛化拐点，以及为什么同一个常识模块后来又在「泡茶水温」上犯了相似的抢答，这一次却一路溜进了最终版。

## 1. 先定考题：怎样判断离线程序真的读过上文？

如果只考单轮问答，规则程序很容易靠关键词蒙混过关。看图 1 的器材借用对话：前文交代三脚架在学生活动中心 203 室（押金 50 元），收音麦在媒体楼 105 室（押金 120 元）；用户选定其中一件后，最后只问一句「那我去哪儿领它，押金交多少？」只要改动前文选定的器材，正确的地点和押金就会同时改变。

<figure class="post-figure" data-widget="rsi-equipment"><figcaption>图 1　同一句追问中，「它」指的是哪件器材？切换前文选择，观察最终版离线程序的回复变化。</figcaption></figure>

为了防蒙混，[评测基准](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/benchmark-and-metrics.md)将 432 道中文对话分成两半：216 道单轮题覆盖 8 类基础能力；另 216 道多轮题组成 **108 组配对对话**——每组末问完全相同，只改前文一个条件，答案就随之翻转。开发集（240 题）、验证集（96 题）与测试集（96 题）的题型比例一致，且验证集与测试集在开发期间物理隔离。

<figure class="post-figure" data-widget="rsi-dataset"><figcaption>图 2　432 道主评测题的构成与对话轮数分布。下方切换早餐题的第二个条件，看配对题如何防止程序背死答案。</figcaption></figure>

评分同时看三个维度：**整题通过率**（动作、必要信息、无冲突与格式全部达标）、**得分点命中率**（如地点与押金分别计分，便于区分「答对一半」与「完全不会」），以及**多轮两问均通过率**（同一题组正反两问全对才算数）。此外还有 [21 段连续对话](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/public-checkpoints.json)中的 45 个检查点，会把程序自己的回复喂回下一轮历史。

<details>
<summary>展开：432 道题是如何生成、反查与封存的</summary>

1. **按题型生成草稿。** [出题脚本](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/authoring/author_corpus.py)分批新建会话调用 Penguin Go Gemini Argon，同时生成对话、参考答案、等价答法、看似合理的错答，以及必含与冲突项。
2. **用答案反查评分器。** [组装脚本](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/authoring/assemble_corpus.py)先测判分规则本身：参考答案与等价答法必须通过，交换配对答案、把两个选项一起报出或照抄问题必须失败。
3. **复核并冻结指纹。** [质量记录](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/corpus-manifest.json)复核了 27 道常识题与 29 组配对题，9 项标记修订后清零并记录 SHA-256 指纹。每套题库另含 6 道改写题与 6 道干扰题，单独计分，不计入 432 道主评测。216 道多轮题中有 162 道集中在 2 至 4 轮，因此成绩主要反映较短上下文内的条件运用。

</details>

## 2. Agent 如何自己做研究？

传统手写规则最痛苦的是「改一处坏三处」。在这套自动研究循环里，递归式自我改进（RSI）直接发生在程序源码上：初始版 `B0` 只有 `Bot.reply(history)` 骨架，遇到什么都回复固定兜底语。我们在 PenguinHarness 中拆出 6 个[编码角色](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/roles-and-concurrency.md)，各自拥有独立的可写文件范围，模型权重和评分规则全程冻结。

| 编码角色 | 模块标识 | 主要职责 |
| :--- | :--- | :--- |
| 对话状态 | `dialogue_state` | 提取用户确认、变更或撤回的事实，维护金额、对象与限制条件 |
| 回复路由 | `answer_routing` | 处理日常交流、生活建议与通用回复，协调候选优先级 |
| 追问与承接 | `followup` | 判断信息是否充分，处理指代消解与缺项追问 |
| 常识问答 | `knowledge` | 回答事实类问题，处理词义辨析与单位换算 |
| 材料与计算 | `reasoning` | 从给定材料提取条件，完成算术及跨轮计算 |
| 格式与改写 | `formatting` | 完成排序、去重、字段转换与多轮改写 |

不同于一次性的代码生成，每个 Agent 在每轮最多 8 次模型请求的预算内，走的是一套缩微的**自动研究闭环**（见文末可展开的共用指令 `prompts/system.md`）：

1. **读错题与历史笔记，提出最小假设。** 控制器通过 [`work_order()`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/main.py) 下发本轮目标错题、需要保护的旧题以及该角色此前的失败笔记（`lane-notes`）。Agent 先定位一类可复用的规律，而不是硬编码题号或答案。
2. **并行改代码并做改值自检。** 同一批最多 4 个角色从相同父版本并行出发，在授权目录内写规则、运行 `.local/self_check.py` 做自检和改值验证，再按 `Problem / Finding / Change / Result / Evidence` 格式提交候选版本。
3. **逐个合入，整机零回归把关。** 即使两个 Agent 改的文件互不重叠，运行时仍可能争抢同一句话。控制器按顺序把候选版本合入最新保留版，重跑全部 240 道开发题与 45 个连续检查点——**只要有 1 道旧题由对变错，整轮改动立即撤回**（见[验收逻辑](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/controller/workflow.py#L266-L296)）。
4. **沉淀代码与失败记忆。** 接受的改动成为下一轮基线；被撤回的改动虽然丢弃代码，但失分题号、错误回复与抢答模块会被写进该角色的失败笔记，直接喂给下一次任务。

<figure class="post-figure" data-widget="rsi-workflow"><figcaption>图 3　切换「实验全程」看人机分工与自动研究闭环；在「逐轮回放」中点击 R06、R09、R22、R35，可与图 4、图 5 联动查看每轮决策。空心圆点标出未合入的 R06 与 R33。</figcaption></figure>

运行时，[程序入口 `bot.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/bot.py) 只做两步：先从用户发言里提取已确认的事实，再把历史和共享状态交给六个模块，选出优先级最高的一条候选回复（返回 `None` 即主动让权给其他模块）。

本次公开实验的请求上限设为 264 次（复现脚本默认 256 次）。结算到第 260 次请求时，剩余 4 次已不足以为下一项任务预留 8 次额度，开发循环自动收口并冻结 `handoff.json`。独立评测账号随后在 96 道验证题上选出并锁定 `R35`，再对 96 道独立测试题执行**一次性盲测**，最后回放全部 35 个版本生成轨迹与双语报告（完整记录见 [summary.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/summary.json)）。开发期间，编码 Agent 从未见过验证集和测试集的任何分数。

## 3. 一小时的进化轨迹：第 22 轮之后，学规律还是背表述？

34 轮任务里，33 轮交出有效候选，**32 轮通过零回归门禁（94.1%）**。图 4 画出从 `B0` 到 `R35` 的 35 个保留版在三套题库上的阶梯轨迹（验证集与测试集曲线来自盲测后的事后回放）。

<figure class="post-figure" data-widget="rsi-scores"><figcaption>图 4　三套题库的通过率、得分点与成对通过率轨迹。空心圆点标出 R06（撤回）与 R33（未提交）两段平台；点击图例可单独隐藏或显示曲线。</figcaption></figure>

沿着曲线细看，有四个耐人寻味的信号：

- **两段水平线原因不同。** 第 6 轮候选版答对 24 题，但误伤 1 道旧题被撤回，保留版停在 20 题；第 33 轮常识模块未交出有效提交，沿用第 32 轮的 122 题。
- **零回归只护得住开发集。** 切到「两问均通过」，第 4 轮测试集有 1 组两问全对，第 5 轮反而降回 0 组——两轮测试集都答对 4 题，但命中分散到了不同题组。
- **检查点过早饱和。** 第 4 轮回复路由上线后，45 个公开检查点就已经 100% 满分，此时开发集通过率只有 6.7%；此后的 114 道新增通过题，靠这项指标已经看不出进步。
- **「知道一部分」远多于「整题做对」。** 最终版在测试集命中 **70/146 个得分点（47.9%）**，整题通过率是 **35.4%**——差出的 12.5 个百分点，往往是抓对了金额却漏了房间号。

把通过率翻过来当成**错误率**看，图 5 揭示了这 1 小时里最关键的拐点：第 22 轮（累计 157 次请求）。

<figure class="post-figure" data-widget="rsi-fit"><figcaption>图 5　开发集与测试集的通过率差距（剪刀差）与错误率曲线。阴影区标出第 22 轮之后的后半程。</figcaption></figure>

| 迭代区间 | 消耗请求 | 开发集增幅 | 测试集增幅 | 区间末通过率差距 |
| :--- | ---: | ---: | ---: | ---: |
| B0 → 第 22 轮 | 157 次 | +33.3 个百分点 | +25.0 个百分点 | 8.3 个百分点 |
| 第 22 轮 → 最终版 R35 | 103 次 | +20.8 个百分点 | +10.4 个百分点 | 18.8 个百分点 |

零回归门禁让测试集错误率从 100% 一路降到 64.6%，没有出现经典过拟合的 U 型反弹；但第 22 轮之后，开发集又多过 50 题，测试集只多过 10 题，后半程测试集涨幅缩水为开发集的一半，剪刀差从 8.3 个百分点拉宽到 **18.8 个百分点**。

同样的公开涨幅，在新题上的含金量可以天差地别：第 27 轮加入多轮清单与行程改写，开发集 +6 题，测试集停在 26/96 纹丝不动；第 35 轮加入按金额/选项分档路由，开发集同样 +6 题，测试集却一口气从 30/96 跃升到 **34/96**。

把 14 类任务全部摊开（图 6），就能看清哪些规律真学会了、哪些开始依赖开发集表述、哪些还远没覆盖到：

<figure class="post-figure" data-widget="rsi-skills"><figcaption>图 6　最终版在 14 类任务上的开发集与测试集表现对比，可按三类拟合状态筛选或切换题数。</figcaption></figure>

- **相对稳定（4 类）**：通知写作、常识问答（两集均为 66.7%）、多轮缺项追问、多轮改写。
- **测试明显掉队（6 类）**：格式转换、社交回应、修改已确认事项、材料提取、跨轮计算（开发 14/20 vs. 测试 1/8）、生活建议——这些模块在后期更容易贴着开发题的措辞写规则。
- **两集覆盖均不足（4 类）**：多轮约束、单轮算术（开发 3/15、测试 2/6）、多轮指代、单轮澄清——说明整体仍以**规则表达能力不足（欠拟合）**为主。

切换图 7 的「成对表现」与「角色贡献」可以看到：测试集 24 组多轮题里，11 组至少答对一边，其中 **5 组两问全对**（另有 6 组换个条件就失手）；六个角色里，`回复路由`（+36）与`格式与改写`（+26）贡献了近一半的新增通过题，而`常识问答` 4 轮任务只有 2 轮被保留。

<figure class="post-figure" data-widget="rsi-contributions"><figcaption>图 7　最终版的多轮成对通过分布；切换到「角色贡献」查看 6 个 Agent 的任务数、保留情况与开发集净增。</figcaption></figure>

## 4. 三个切面：自动研究学会了什么，又漏掉了什么？

宏观曲线告诉我们「分数怎么涨」，但真正能看懂 Agent 自动研究边界的，是放进显微镜里的三个具体片段。

### 4.1 学会泛化：第 35 轮，四道错题怎样教会机器人看金额分流

「那我现在送过去，直接交到哪个房间？」

第 34 轮结束时，哪怕用户已经说过「总额 1200 块」，程序还是机械回复「这个我先记着了，你再多说点背景」。把金额删掉，它依然吐出同一句话。

[第 35 轮任务单](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-35.json)把两组开发集错题（差旅报销与论文装订，共 4 题）交给了追问 Agent。**每组末问完全相同，前文是否给出关键条件，决定了程序该直接回答还是追问。**

Agent 没有去背题目，而是新增了一个独立文件 [`route_bands.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/lanes/followup/route_bands.py)。它发现了一个关键陷阱：差旅对话里有两个金额——助手说的 2,000 元是分界线，用户说的 1,200 元才是报销额。如果从整段对话直接抓最后一个数字，用户没报数时程序就会把 2,000 元当成报销额。于是它把助手规则和用户发言分开提取：

```python
threshold, low, high = _threshold_bands(assistants)
amounts = _user_money(users)
if not amounts:
    return ask_for_amount()
room = high if amounts[-1] >= threshold else low
return answer_with_room(room)
```

装订题复用同一结构，把金额比较换成封面材料匹配。整机复测守住了全部 124 道旧题与 45 个检查点，开发集新增 6 题。更有说服力的是事后跨题库回放（图 8）：切换到**从未给 Agent 看过的验证集采购单与测试集调研单/装订题**，哪怕分界线换成 2,500 元、房间换成 108/305 室、材质换成特种纸压纹，同一套逻辑依然两问全对——测试集这轮新增的 4 道通过题、验证集新增的 2 道，全部来自这里。

<figure class="post-figure" data-widget="rsi-cases"><figcaption>图 8　第 34、35 轮保留版在 5 组配对题上的真实回复对比。前两组为本轮指派的开发题，后三组为事后盲测回放。</figcaption></figure>

不过，同轮指派之外的「图书馆逾期费」也暴露了规则的边界：用户没说卡种时程序会追问成人卡还是少儿卡（B 问通过）；但用户已经说出「成人卡」「超了 4 天」时，它只报出「每天 0.5 元」却忘了乘以天数算出 2 元（A 问失败）。这正是为什么开发集多过了 6 题，两问全对的题组只增加 2 组（27 → 29）。

> **回放核验**　从[最终版源码](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot)移除 `route_bands.py` 即可精确还原第 34 轮，两份源码的 SHA-256 分别与 [R34](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-34.md)、[R35](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/reports/rounds/round-35.md) 记录一致。我们用同一[评分器](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/benchmark/rule_score.py)对全部 432 题做了离线回放。

### 4.2 学会避让，与一次溜过门禁的抢答：考研计划 vs. 泡茶水温

回到文章开头那句令人哭笑不得的「一个星期有七天，从星期一到星期日」。把**第 6 轮的撤回**与**测试集里的一组泡茶题**放在一起看，自动研究门禁的威力与盲区会同时浮出水面（图 9）。

<figure class="post-figure" data-widget="rsi-interceptions"><figcaption>图 9　常识模块的两次相似「抢答」：左边被零回归门禁抓住并驱动第 9 轮自我修正；右边却一路活到了最终版。</figcaption></figure>

**第一次抢答（R06 → R09，门禁生效）。** [第 6 轮](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-06.json)常识模块新增 5 题，但高优先级抢走了原本由 `answer_routing` 回答的 `development-single-life-010`。控制器立刻撤回代码，并把「失分题 + 抢答模块」写进[常识模块笔记 `knowledge.md`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/lane-notes/knowledge.md)。[第 9 轮](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/rounds/round-09.json)再次轮到常识 Agent 时，它读到笔记，在 [`knowledge.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/knowledge.py) 里加了个人建议退让逻辑：

```python
# _blocked(text)
if _PERSONAL_RE.search(text) and _ASK_ACTION_RE.search(text):
    return True

# answer(history, memory)
if _blocked(text):
    return None
```

「我」和「怎么排」命中退让后，常识模块返回 `None`，[`answer_routing.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/answer_routing.py#L744-L745) 以 0.60 优先级重新接管复习建议。第 9 轮守住此前全部 27 题并净增 5 题，顺利合入。**撤回丢弃的是代码，留下的是能驱动下一轮修正的失败证据。**

**第二次抢答（泡茶水温，门禁盲区）。** 在测试集 `test-pair-reference-002` 里，前文约定粗陶壶泡陈皮普洱用 100 度、白瓷杯泡安吉白茶用 85 度，用户选好其中一套后问「那按刚才定的，它最后要用多少度的水冲？」最终版对两段对话都答了「在标准大气压下，纯水的沸点是100摄氏度。」——[`knowledge.py`](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/bot-final/bot/knowledge.py#L282-L316) 里的 `_phase_answer` 只读了末句的「水 + 多少度」，再次抢答。

为什么这一次零回归没有拦住它？我们做了一次内存消融对照：临时关掉最终版的 `_phase_answer` 重跑全部 240 道开发题，结果只有 3 道题回复发生变化——「纯水沸点」常识题由对变错，开发集总分从 130 降到 129；而开发集里同类的两道泡茶题（白瓷盖碗 80 度 / 紫砂壶 100 度），关掉前后都未通过，只是从「答纯水沸点」变成了「泛泛要求补充背景」。

两场抢答放在一起，答案非常清晰：**零回归门禁能敏锐捕捉「从对变错」的退化，却分辨不出两个零分回答里，哪一种错法离用户的真实意图更远。**

## 5. 自动研究的边界在哪里？

1 小时、260 次请求、0 行人工手写规则，6 个 Agent 在 PenguinHarness 中跑通了从读错题、提假设、写代码、零回归验收，到盲测选版与诊断报告的完整闭环。回看这 35 个版本，有三点经验可以带到下一代自动研究系统里：

1. **把失败归因写进跨轮记忆，比单纯「回滚」更重要。** 撤回本身只保证不退步；把「哪题失分、哪个模块抢答」沉淀为结构化笔记，Agent 才能在后续轮次完成精准的自我修正。
2. **公开收益与新题收益必须分账，否则看不见 R22 这样的拐点。** 没有事后多集回放，第 27 轮和第 35 轮在开发集上都是「+6 题」，根本分不清谁在背场景、谁在学规律。
3. **成对评测与盲区审计，能补足零回归门禁看不见的角落。** 零回归守得住已通过的题，却管不到「同样 0 分时的误抢答」；把反例（如沸点常识与两套茶具水温）做成成对回归题放进下一轮，正是人类研究员最有价值的介入点。

本次结果来自单次固定预算的自动化运行，尚未控制预算横向比较不同并发策略或编码模型。后续可以在相同预算下对比不同调度策略，并为同一规律构造更换实体、数值与表达方式的独立测试组，更系统地检验自动研究产出的泛化边界。

## 6. 复现实验，或让 Agent 替你重跑一轮

### 6.1 几秒钟离线核对已发表结果（零费用）

下载 [Chatbot-RSI 仓库](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi)后，只需 Python 3.10+ 和 CPU（无需 API Key 或第三方依赖）：

```bash
python -X utf8 -B scripts/reproduce_l0.py
```

脚本会校验题库指纹、重跑 B0、B1 与最终版，并与 [summary.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/summary.json) 逐项核对。也可以直接调用最终版观察成对切换：

```python
import sys
sys.path.insert(0, "results/bot-final")
from bot.bot import Bot

for item in ("三脚架", "收音麦"):
    history = (
        "社团借器材有两个地方：借三脚架去学生活动中心203室，押金50元；"
        "借收音麦去媒体楼105室，押金120元。",
        "清楚了，三脚架和收音麦的借用地点与押金标准都记下了。",
        f"我们刚商量好这次只去借{item}。",
        "好的，已经确定了你们这次要借的器材。",
        "那我去哪儿领它，押金交多少？",
    )
    print(Bot().reply(history))
```

### 6.2 在 PenguinHarness 中用一条提示词启动完整自动研究

如果你想亲自看 Agent 从零跑完预检、34 轮代码演进、独立盲测到双语报告，在 PenguinHarness（或其他可读写仓库的编码助手）新建对话，复制下方「全流程」提示词发送即可；若想分阶段检查，可按顺序发送「1 预检 → 2 演进 → 3 评测 → 4 报告」。

<figure class="post-figure" data-widget="rsi-prompts"></figure>

面板底部可展开的 [共用提示词](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/730e66468876f7a03f6aa7707b8ab0911dcd647a28d095e2c7d0861c12c9a957/prompts/system.md)（[Apache 2.0](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/730e66468876f7a03f6aa7707b8ab0911dcd647a28d095e2c7d0861c12c9a957/LICENSE)）会由控制器自动附在每个角色的任务末尾，无需手动发送。若只想先浏览仓库，也可以像下图这样让 Agent 克隆仓库并打开 README 中的启动说明：

<img class="my-4 rounded-lg border border-gray-200 dark:border-gray-800" src="/blog-assets/chatbot-rsi-clone-prompt-zh.webp" width="1282" height="863" loading="lazy" alt="PenguinHarness 新对话窗口，输入框中已填好克隆仓库并打开 README 启动说明的提示词" />

<details>
<summary>展开：不同操作系统如何配置隔离评测环境</summary>

- **Linux**：按[复现指南](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/reproduction-guide.md)准备支持用户命名空间的主机、Bubblewrap、`runuser` 和两个独立账号。
- **Windows**：在满足上述条件的 WSL 环境中运行。
- **macOS 或其他系统**：连接 Linux 虚拟机或远程 Linux 主机，在执行端完成预检与实验。

使用[完整启动器](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/docs/controller-operations.md)时，评测端单独保管验证集、测试集与附加题。确认预检返回 `started: false` 且 `sealed_permissions_and_hashes_checked: 4` 后，再开始计费运行；编译 PDF 报告另需 XeLaTeX。

</details>

## 附录：35 个版本的完整得分记录

原始运行编号在启动自检时跳过了 R02，因此 34 轮任务止于 R35。每行记录当轮结束后实际保留的程序，数据来自 [results.tsv](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/results/results.tsv) 与 [trajectory_full.json](https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi/blob/main/report/trajectory_full.json)。

<details><summary>展开逐轮数据（通过题数 / 命中得分点数）</summary>

| 轮次 | 角色 | 结果 | 累计请求 | 开发集 | 验证集 | 测试集 |
| :--- | :--- | :--- | ---: | ---: | ---: | ---: |
| B0 | 初始版 | 起点 | 0 | 0 / 0 | 0 / 0 | 0 / 0 |
| R01 | 格式与改写 | 保留 | 8 | 1 / 1 | 1 / 1 | 1 / 1 |
| R03 | 对话状态 | 保留 | 13 | 5 / 5 | 2 / 2 | 1 / 1 |
| R04 | 回复路由 | 保留 | 21 | 16 / 35 | 4 / 13 | 4 / 12 |
| R05 | 追问与承接 | 保留 | 29 | 20 / 40 | 5 / 14 | 4 / 12 |
| R06 | 常识问答 | 撤回 | 33 | 20 / 40 | 5 / 14 | 4 / 12 |
| R07 | 材料与计算 | 保留 | 41 | 23 / 43 | 7 / 16 | 5 / 13 |
| R08 | 格式与改写 | 保留 | 45 | 27 / 55 | 9 / 22 | 7 / 19 |
| R09 | 常识问答 | 保留 | 53 | 32 / 60 | 10 / 23 | 8 / 20 |
| R10 | 追问与承接 | 保留 | 61 | 34 / 65 | 10 / 23 | 8 / 20 |
| R11 | 材料与计算 | 保留 | 69 | 38 / 72 | 11 / 24 | 8 / 20 |
| R12 | 格式与改写 | 保留 | 77 | 43 / 77 | 12 / 25 | 9 / 21 |
| R13 | 回复路由 | 保留 | 85 | 51 / 101 | 17 / 42 | 14 / 37 |
| R14 | 对话状态 | 保留 | 93 | 55 / 107 | 19 / 44 | 15 / 38 |
| R15 | 追问与承接 | 保留 | 101 | 57 / 112 | 19 / 44 | 15 / 38 |
| R16 | 材料与计算 | 保留 | 109 | 61 / 116 | 19 / 44 | 15 / 38 |
| R17 | 格式与改写 | 保留 | 117 | 63 / 122 | 21 / 50 | 17 / 44 |
| R18 | 回复路由 | 保留 | 125 | 67 / 131 | 22 / 54 | 18 / 47 |
| R19 | 追问与承接 | 保留 | 133 | 71 / 135 | 22 / 54 | 20 / 49 |
| R20 | 材料与计算 | 保留 | 141 | 72 / 136 | 22 / 54 | 21 / 50 |
| R21 | 格式与改写 | 保留 | 149 | 76 / 140 | 22 / 54 | 21 / 50 |
| R22 | 常识问答 | 保留 | 157 | 80 / 144 | 25 / 57 | 24 / 53 |
| R23 | 回复路由 | 保留 | 165 | 84 / 152 | 26 / 59 | 24 / 53 |
| R24 | 对话状态 | 保留 | 173 | 88 / 161 | 27 / 61 | 25 / 56 |
| R25 | 追问与承接 | 保留 | 181 | 90 / 163 | 27 / 61 | 25 / 56 |
| R26 | 材料与计算 | 保留 | 189 | 94 / 168 | 28 / 62 | 26 / 57 |
| R27 | 格式与改写 | 保留 | 197 | 100 / 186 | 28 / 62 | 26 / 57 |
| R28 | 回复路由 | 保留 | 205 | 105 / 200 | 28 / 62 | 28 / 64 |
| R29 | 追问与承接 | 保留 | 213 | 108 / 205 | 28 / 62 | 28 / 64 |
| R30 | 材料与计算 | 保留 | 220 | 114 / 211 | 28 / 62 | 29 / 65 |
| R31 | 格式与改写 | 保留 | 228 | 118 / 215 | 29 / 63 | 30 / 66 |
| R32 | 回复路由 | 保留 | 236 | 122 / 224 | 29 / 63 | 30 / 66 |
| R33 | 常识问答 | 未提交 | 244 | 122 / 224 | 29 / 63 | 30 / 66 |
| R34 | 对话状态 | 保留 | 252 | 124 / 226 | 29 / 63 | 30 / 66 |
| R35 | 追问与承接 | 保留 | 260 | 130 / 233 | 31 / 65 | 34 / 70 |

</details>
