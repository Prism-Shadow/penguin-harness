# 默认提示词：长任务转入后台执行，后续工作续用原 Subagent

- **Date:** 2026-12-18
- **Type:** feature
- **Scope:** `core`
- **PR:** [#2311](https://github.com/Prism-Shadow/penguin-harness/pull/2311)

[English](2026-12-18-background-long-work-prompt.md)

默认系统提示词的 `# Tool use` 一节新增一条规则：不要被长任务阻塞。预计超过一两分钟的工作（构建、完整测试套件、长时间调研、多文件实现、等待慢服务）一开始就以 `run_subagent` 或 `exec_command` 加 `run_in_background: true` 放到后台。后台运行期间，Agent 继续做互不依赖的工作或回答用户，不靠轮询干等；完成结果会以 `[background_task_done]` 消息自动送达。只剩等待时，Agent 简短说明正在运行什么、接下来做什么，然后结束本轮。Subagent 则要等自己的后台工作完成再作答，因为它的最终回答就是调用方收到的结果。前台 `run_subagent` 只用于下一步就要用到结果的短小子任务。

`exec_command`、`input_command`、`run_subagent` 与 `input_subagent` 的工具描述写明了哪些调用会自动回报完成、哪些需要轮询：超出 `yield_time_ms` 的前台 `exec_command` 不会回报；前台 `run_subagent` 超时后转入后台并自动回报，默认等待由 300000 ms 降为 60000 ms。`input_subagent` 把给 Subagent 发消息描述为「发出即返回」：带 prompt 的调用（插话或续跑）在消息送达后立即返回，该轮结束时自动回报；`yield_time_ms` 只作用于空 prompt 轮询。这一行为的运行时改动见 [#2310](https://github.com/Prism-Shadow/penguin-harness/pull/2310)，两者一起合入。

`# Suggested workflows` 还规定相关的后续工作续用既有 Subagent（`input_subagent` 带 `prompt`），只有独立的工作才新开：调研出方案后让它实现、它的代码出了问题让它修、用户追加的需求要用到它先前的分析，都续用；互相独立的并行任务、需要新视角的交叉评审，才新开 `run_subagent`。`run_subagent` 的描述写明每次调用都创建新会话、不记得此前的任何 Subagent，后续工作改用 `input_subagent`；`input_subagent` 的描述改为以「继续既有 Subagent」开头。

内核版本前进到 `2026-12-18`（`prompt` 与 `tools` 两个标签页）。这两个标签页仍是内置默认值的存量 Agent 经内核更新采纳本次改动，用户改过的标签页保持不变。
