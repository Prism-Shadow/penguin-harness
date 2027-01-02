// Verbatim prompts/system.md from Prism-Shadow/penguin-harness-chatbot-rsi at 730e664 (Apache-2.0).
import sharedWorkOrder from "./shared-work-order.txt?raw";
import { useState } from "react";
import { SiteCopyButton } from "@prismshadow/penguin-ui/site";
import { Switch, txt } from "./common";

// Operator prompts adapted from the README and docs/controller-operations.md.
// The full launcher transfers the frozen handoff and invokes the evaluator itself.
export function Prompts() {
  const [step, setStep] = useState(0);
  const steps = [
    {
      label: txt("全流程", "Full run"),
      title: txt("从 B0 开始，运行实验并生成双语报告", "Run from B0 and produce both reports"),
      body: txt(
        `从 B0 开始，启动多 Agent 代码演进，目标 34 轮，构建离线中文对话机器人。
6 个 Agent 分工开发，最多 4 路并发，调度 4 轮。
总预算 256 次模型请求，每项任务最多 8 次。

每轮先根据开发集错题修改代码，提交前自检。
依次合入候选修改，复测 240 道开发题和 45 个对话检查点。
若原先通过的任一项失分，撤回修改，将失败原因交给下一轮。

开发结束后冻结候选清单，用 96 道验证题选版。
锁定最终版本，再用 96 道独立测试题盲测一次。
盲测后回放 B0 和每轮保留版在三套题库上的得分，完成 34 轮时共 35 个记录点。

导出 summary.json、results.tsv 和 trajectory_full.json。
若有第 22 轮记录，比较该轮和最终版的开发集与测试集通过率差距。
分析 14 类任务的拟合情况，生成中英文 PDF 报告。

使用当前工作区的 Chatbot-RSI，缺少仓库时先克隆
https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi
按当前系统选择运行环境，预检通过并隔离评测数据后再启动。
预算不足时记录实际轮数和停止原因，按实测结果报告。`,
        `Start at B0 and aim for 34 rounds of multi-agent coding.
Build an offline Chinese chatbot with six coding agents.
Run at most four tasks in parallel over four scheduling passes.
Budget 256 model requests in total and at most eight per task.

Use development failures to guide edits. Self-check before committing.
Integrate candidates one at a time. Retest 240 development dialogues
and 45 live checkpoints. Revert any loss of a previous pass and
send the failure details to the next task.

Freeze the shortlist and select on 96 validation dialogues.
Lock the winner and test it once on 96 held-out dialogues.
Only then replay B0 and each retained version across all splits.
A 34-round run has 35 checkpoints including B0.

Export summary.json, results.tsv and trajectory_full.json.
If Round 22 exists, compare its development–test gap with the final gap.
Analyze all 14 skills and produce English and Chinese PDF reports.

Use the current Chatbot-RSI checkout or clone it from
https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi
Choose a compatible host. Verify isolation before launching.
If the budget runs out, report the actual rounds and stop reason.`,
      ),
      check: txt(
        "复现提示词默认给 256 次预算（本文公开实测上限 264 次，结算 260 次后停止）。真实运行会产生模型调用费用，核对已发表分数可直接运行上方的离线命令。",
        "The prompt defaults to 256 requests (the published run capped at 264 and stopped at 260). Live runs incur model charges; use the offline command above to verify published scores.",
      ),
    },
    {
      label: txt("1 预检", "1 Check"),
      title: txt("准备题库与六个编码角色", "Prepare the data and six coding roles"),
      body: txt(
        `在当前工作区打开 Chatbot-RSI。若还没有仓库，请先克隆
https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi

检测当前系统，按 docs/controller-operations.md 选择执行环境。
核对服务与模型，运行环境检查、模拟流程和题库指纹校验。
让编码 Agent 只能访问开发题，验证集、测试集及附加题由评测端保管。
注册六个编码角色，使用新运行编号完成启动前检查。
返回运行环境、隔离检查结果和预算，先不发起模型调用。`,
        `Open Chatbot-RSI in the workspace or clone it from
https://github.com/Prism-Shadow/penguin-harness-chatbot-rsi

Check the host and follow docs/controller-operations.md.
Verify the service and model, simulate the workflow and check deck hashes.
Give coding agents access only to development items.
Keep validation, test and probe files with the isolated evaluator.
Register all six coding roles and check a fresh run ID.
Report the host, isolation checks and budget without starting model tasks.`,
      ),
      check: txt(
        "完整预检应返回 started: false，且四份隔离文件均通过校验。",
        "Expect started: false and four verified held-out files.",
      ),
    },
    {
      label: txt("2 演进", "2 Code"),
      title: txt("按开发集反馈迭代", "Iterate on development feedback"),
      body: txt(
        `沿用通过预检的配置，从 B0 启动多 Agent 代码演进，目标 34 轮。
最多 4 路并发，调度 4 轮，总预算 256 次请求，单任务最多 8 次。

每次提交前运行自检。控制器逐个合入候选修改，
在最新保留版上复测 240 道开发题和 45 个对话检查点。
旧题失分立即回退，保留错误回复、涉及模块和回退原因。
按实际完成的任务保存各轮保留版、得分和请求数。

停止时冻结 handoff.json，报告停止原因和各角色的保留次数。
如果启动器已自动进入独立评测，跟踪同一次运行。`,
        `Use the checked configuration. Target 34 coding rounds from B0.
Allow four concurrent tasks, four passes and 256 requests in total.
Limit each task to eight requests. Self-check before every commit.

Integrate each change on the latest retained version.
Retest 240 development dialogues and 45 live checkpoints.
Revert any regression. Record the reply, module and reason.
Save each retained version, score and request count.

Freeze handoff.json. Report the stop reason and acceptances by role.
If the launcher begins evaluation automatically, monitor the same run.`,
      ),
      check: txt(
        "记下运行编号、实际请求数和交接文件。若未产生 B1，停止并说明原因。",
        "Record the run ID, settled requests and handoff. Stop if no B1 qualified.",
      ),
    },
    {
      label: txt("3 评测", "3 Test"),
      title: txt("先锁定版本，再做一次盲测", "Lock the winner before testing"),
      body: txt(
        `用本次运行冻结的 handoff.json 核对独立评测进度。
已有评测记录时读取结果，正在评测时等待完成，不重复盲测。

若尚未启动评测，由独立评测端比较 B1 和入围版本。
使用 96 道验证题选定最终版，写入 final-lock.json。
只对锁定版执行一次 96 道独立测试题的盲测。
两套题库各自的 12 道附加题单列计分。

盲测结束后，再回放 B0 和每轮保留版在三套题库上的得分。
导出 summary.json、results.tsv 和 trajectory_full.json。
回放分数只用于分析，不再交给编码 Agent。`,
        `Check evaluation status against this run’s frozen handoff.json.
Read completed results or wait for an active evaluation. Never retest.

If evaluation has not started, have the independent evaluator compare
B1 and the shortlisted versions on 96 validation dialogues.
Write the winning commit to final-lock.json.
Test the locked version once on 96 held-out dialogues.
Score each split’s 12 additional probes separately.

After testing, replay B0 and all retained versions across the three splits.
Export summary.json, results.tsv and trajectory_full.json.
Keep replay results out of the coding loop.`,
      ),
      check: txt(
        "核对最终提交标识和盲测记录。完整 34 轮对应 35 个记录点，含 B0。",
        "Check the locked commit and test record. A full run has 35 checkpoints including B0.",
      ),
    },
    {
      label: txt("4 报告", "4 Report"),
      title: txt("用本次数据生成中英文报告", "Report this run in both languages"),
      body: txt(
        `读取本次运行的 summary.json、results.tsv 和 trajectory_full.json。
画出三套题库的通过率与错误率曲线，标明验证和测试成绩来自事后回放。
若有第 22 轮记录，比较该轮和最终版的开发集与测试集通过率差距。
按 14 类任务分析拟合情况，用真实输入、代码改动和回复解释得失。

在独立目录更新图表和中英文报告源文件，保留仓库原始结果。
核对表格和正文后运行 python3 -B report/build_reports.py。
返回两份 PDF 的路径。缺少依赖或数据时说明未完成的部分。`,
        `Read this run’s summary.json, results.tsv and trajectory_full.json.
Plot pass and error rates for all splits. Label retrospective scores.
If Round 22 exists, compare its development–test gap with the final gap.
Analyze the 14 skills using actual inputs, code changes and replies.

In a separate directory, update the figures and both report sources.
Preserve the published results. Check tables and prose against this run.
Run python3 -B report/build_reports.py and return both PDF paths.
Identify any missing dependencies or unmeasured results.`,
      ),
      check: txt(
        "核对两份报告使用的运行编号、实际轮数和数据来源。",
        "Check the run ID, actual round count and source data in both reports.",
      ),
    },
  ];
  const current = steps[step]!;
  return (
    <div className="rs-prompts">
      <Switch
        label={txt("全流程或分步执行", "Full run or individual stages")}
        items={steps.map((s) => s.label)}
        value={step}
        select={setStep}
      />
      <div className="rs-top">
        <b>{current.title}</b>
        <SiteCopyButton
          key={step}
          text={current.body}
          label={txt("复制提示词", "Copy prompt")}
          announcement={txt("已复制", "Copied")}
        />
      </div>
      <div className="rs-prompt-text" aria-live="polite">
        {current.body}
      </div>
      <div className="rs-note">
        <b>{txt("核对", "Check")}　</b>
        {current.check}
      </div>
      <details className="rs-instructions">
        <summary>
          {txt(
            "展开编码 Agent 的完整共用提示词（英文）",
            "Full shared instructions for coding agents",
          )}
        </summary>
        <div className="rs-top">
          <span>prompts/system.md · 730e664</span>
          <SiteCopyButton
            text={sharedWorkOrder}
            label={txt("复制原文", "Copy original")}
            announcement={txt("已复制", "Copied")}
          />
        </div>
        <div className="rs-prompt-text" tabIndex={0}>
          {sharedWorkOrder}
        </div>
      </details>
    </div>
  );
}
