import { useState } from "react";
import replay from "./case-replay.json";
import {
  colors,
  names,
  percent,
  role,
  rounds,
  previous,
  txt,
  Switch,
  totals,
  verdict,
  last,
} from "./common";

export function Equipment() {
  const [choice, set] = useState(0);
  const mic = choice === 1;
  const item = mic ? "收音麦" : "三脚架";
  return (
    <>
      <div className="rs-top">
        <Switch
          label={txt("选择器材", "Select equipment")}
          items={[txt("借三脚架", "Tripod"), txt("借收音麦", "Microphone")]}
          value={choice}
          select={set}
        />
        <span className="rs-tip">{txt("最终版离线回复", "Final offline reply")}</span>
      </div>
      <div className="rs-chat">
        <div className="rs-bubble right">我们刚商量好这次只去借{item}。</div>
        <div className="rs-bubble">好的，已经确定了你们这次要借的器材。</div>
        <div className="rs-bubble right">那我去哪儿领它，押金交多少？</div>
        <div className="rs-bubble" aria-live="polite">
          您要借的<b>{item}</b>在<b>{mic ? "媒体楼105室" : "学生活动中心203室"}</b>，押金
          <b>{mic ? 120 : 50}元</b>。
        </div>
      </div>
      <div className="rs-trail">
        <span>{txt("识别指代", "Reference")}</span>→<span>{item}</span>→
        <span>
          {mic ? "105" : "203"} {txt("室", "room")}
        </span>
        →<span>¥ {mic ? 120 : 50}</span>
      </div>
    </>
  );
}

// benchmark/corpus-manifest.json, by_turns. Each row counts conversations, not messages.
export const userTurnCounts = [
  [120, 28, 34, 28, 20, 6, 4],
  [48, 14, 12, 10, 4, 6, 2],
  [48, 14, 12, 10, 8, 4, 0],
];
export const composition = userTurnCounts.map(([single, ...multi]) => [
  multi.reduce((sum, n) => sum + n, 0),
  (single! / 8) * 5,
  (single! / 8) * 3,
]);

export function Dataset() {
  const [view, setView] = useState(0);
  const [option, setOption] = useState(0);
  const labels = [
    txt("多轮对话", "Multi-turn"),
    txt("单轮客观题", "Objective"),
    txt("日常交流", "Everyday"),
  ];
  const groups = view ? userTurnCounts : composition;
  const sum = groups[0]!.map((_, i) => groups.reduce((total, row) => total + row[i]!, 0));
  const total = totals.passes.reduce((a, b) => a + b, 0);
  return (
    <>
      <div className="rs-top">
        <b>{txt("主评测 · 432 道对话", "432 benchmark dialogues")}</b>
        <Switch
          items={[txt("题型构成", "Tasks"), txt("对话轮数", "Turns")]}
          label={txt("统计维度", "Group by")}
          value={view}
          select={setView}
        />
      </div>
      {view === 0 ? (
        <>
          <div className="rs-deck-key">
            {labels.map((name, i) => (
              <div key={name}>
                <span>
                  <i className={"rs-kind-" + i} />
                  {name}
                </span>
                <b>
                  {sum[i]} <small>{(100 * sum[i]!) / total}%</small>
                </b>
              </div>
            ))}
          </div>
          {composition.map((row, i) => (
            <div className="rs-deck" key={i}>
              <span>{names()[i]}</span>
              <div className="rs-track-area">
                {row.map((n, j) => (
                  <span
                    key={j}
                    className={"rs-kind-" + j}
                    style={{ width: (100 * n) / totals.passes[0]! + "%" }}
                    title={labels[j] + " · " + n}
                    aria-label={labels[j] + " " + n}
                  >
                    <b>{n}</b>
                  </span>
                ))}
              </div>
              <b>{totals.passes[i]}</b>
            </div>
          ))}
          <div className="rs-tip">
            {txt(
              "每行按同一刻度绘制。216 道多轮对话组成 108 对，每组比较两种上下文。",
              "Rows share a scale. The 216 multi-turn dialogues form 108 pairs with different contexts.",
            )}
          </div>
        </>
      ) : (
        <>
          <div className="rs-turns">
            {sum.map((n, i) => (
              <div key={i}>
                <b>{n}</b>
                <i style={{ height: (100 * n) / Math.max(...sum) + "px" }} />
                <span>
                  {i + 1}
                  {txt(" 轮", i ? " turns" : " turn")}
                </span>
              </div>
            ))}
          </div>
          <div className="rs-tip">
            {txt(
              "每次用户发言算一轮，含末问。216 道多轮题中，2 至 4 轮共 162 道，5 至 7 轮共 54 道。",
              "Count user turns including the final question. Of 216 multi-turn dialogues, 162 have 2–4 turns and 54 have 5–7 turns.",
            )}
          </div>
        </>
      )}
      <div className="rs-rule">
        <div className="rs-top">
          <b>{txt("早餐配对题 · 都要无糖豆浆", "Breakfast pair · unsweetened soy milk")}</b>
          <Switch
            label={txt("第二个条件", "Second constraint")}
            items={[txt("最多 10 元", "Up to ¥10"), txt("不吃猪肉", "No pork")]}
            value={option}
            select={setOption}
          />
        </div>
        <div className="rs-breakfast" aria-live="polite">
          {[
            txt("甲 · 纯豆浆配鸡蛋", "A · Plain + egg"),
            txt("乙 · 甜豆浆配油条", "B · Sweet + fritter"),
            txt("丙 · 纯豆浆配猪肉包", "C · Plain + pork bun"),
          ].map((meal, i) => (
            <div key={meal} data-match={i === (option ? 0 : 2)}>
              <span>{meal}</span>
              <span>¥{[12, 9, 10][i]}</span>
              <b>
                {i === 1
                  ? txt("含糖", "Sweetened")
                  : i === (option ? 0 : 2)
                    ? txt("✓ 符合", "✓ Match")
                    : option
                      ? txt("含猪肉", "Pork")
                      : txt("超预算", "Over budget")}
              </b>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

// Correct responses by skill, in report Figure 6 order. Multi-turn rows count
// individual conversations, unlike the strict-pair metric in the trajectory.
const skills: [string, string, number, number, boolean][] = [
  ["通知与请假条", "Drafting", 13, 6, false],
  ["常识问答", "Knowledge", 10, 4, false],
  ["多轮缺项追问", "Follow-up", 10, 5, true],
  ["多轮改写", "Rewrite", 12, 4, true],
  ["格式转换", "Formatting", 14, 3, false],
  ["社交回应", "Social", 9, 2, false],
  ["更改已确认事项", "Corrections", 10, 2, true],
  ["材料提取", "Reading", 8, 1, false],
  ["跨轮计算", "Multi-turn sum", 14, 1, true],
  ["生活建议", "Advice", 8, 0, false],
  ["多轮约束", "Constraints", 8, 3, true],
  ["单轮算术", "Arithmetic", 3, 2, false],
  ["多轮指代", "Reference", 6, 1, true],
  ["单轮澄清", "Clarification", 5, 0, false],
];
export function Skills() {
  const [filter, setFilter] = useState(0);
  const [counts, setCounts] = useState(false);
  return (
    <>
      <div className="rs-top">
        <Switch
          label={txt("按表现筛选", "Filter skills")}
          items={[
            txt("全部 14", "All 14"),
            txt("相对稳定 4", "Stable 4"),
            txt("测试较低 6", "Lower on test 6"),
            txt("覆盖不足 4", "Low 4"),
          ]}
          value={filter}
          select={setFilter}
        />
        <Switch
          label={txt("显示", "Show")}
          items={[txt("通过率", "Rate"), txt("题数", "Count")]}
          value={+counts}
          select={(i) => setCounts(!!i)}
        />
      </div>
      <div className="rs-skill">
        <span>{txt("题型", "Skill")}</span>
        <span style={{ color: colors[0] }}>● {names()[0]}</span>
        <span className="rs-axis">
          <i>0%</i>
          <span>50%</span>
          <i>100%</i>
        </span>
        <span style={{ color: colors[2] }}>◆ {names()[2]}</span>
      </div>
      {skills.map(([cn, en, d, t, multi], i) => {
        if (filter && filter !== (i < 4 ? 1 : i < 10 ? 2 : 3)) return null;
        const a = multi ? 20 : 15,
          b = multi ? 8 : 6,
          dev = (d / a) * 100,
          test = (t / b) * 100;
        return (
          <div className="rs-skill" key={cn}>
            <span>{txt(cn, en)}</span>
            <span>{counts ? d + "/" + a : percent(dev)}</span>
            <div className="rs-track">
              <div
                className="rs-link"
                style={{ left: Math.min(dev, test) + "%", width: Math.abs(dev - test) + "%" }}
              />
              <i style={{ left: dev + "%" }} />
              <i style={{ left: test + "%" }} />
            </div>
            <span>{counts ? t + "/" + b : percent(test)}</span>
          </div>
        );
      })}
    </>
  );
}

export function Contributions() {
  const [view, setView] = useState(0);
  const end = rounds[last]!;
  const lanes = [...new Set(rounds.slice(1).map((r) => r.lane))]
    .map((lane) => {
      const tasks = rounds.filter((r) => r.lane === lane);
      const gain = rounds.reduce(
        (acc, r, i) => acc + (r.lane === lane ? r.passes[0]! - previous(i).passes[0]! : 0),
        0,
      );
      const requests = rounds.reduce(
        (acc, r, i) => acc + (r.lane === lane ? r.requests - previous(i).requests : 0),
        0,
      );
      return { lane, tasks, gain, requests };
    })
    .sort((a, b) => b.gain - a.gain);
  const outcomes = [txt("两问均过", "Both"), txt("只过一问", "One"), txt("均未通过", "Neither")];
  return (
    <>
      <div className="rs-top">
        <Switch
          label={txt("统计维度", "Breakdown")}
          items={[txt("成对表现", "Pairs"), txt("角色贡献", "Roles")]}
          value={view}
          select={setView}
        />
        <span className="rs-tip">
          {view
            ? txt("实心为保留，空心为未保留", "Filled = kept, hollow = not kept")
            : txt("每格代表一组配对题", "One square per pair")}
        </span>
      </div>
      {view === 0 ? (
        <>
          <div className="rs-key">
            {outcomes.map((name, i) => (
              <span key={name}>
                <i className={"rs-kind-" + i} />
                {name}
              </span>
            ))}
          </div>
          {names().map((name, i) => {
            const both = end.pairs[i]!,
              any = end.partial[i]!,
              total = totals.pairs[i]!;
            const results = [both, any - both, total - any];
            return (
              <div className="rs-pair-row" key={name}>
                <b>{name}</b>
                <div className="rs-pair-grid" aria-hidden="true">
                  {Array.from({ length: total }, (_, j) => (
                    <i key={j} className={"rs-kind-" + (j < both ? 0 : j < any ? 1 : 2)} />
                  ))}
                </div>
                <span>
                  {results.map((n, j) => (
                    <span key={j} aria-label={outcomes[j] + " " + n}>
                      <i className={"rs-kind-" + j} />
                      {n}
                    </span>
                  ))}
                </span>
              </div>
            );
          })}
        </>
      ) : (
        <div className="rs-roles">
          <div>
            <span>{txt("角色", "Role")}</span>
            <span>{txt("各次任务", "Tasks")}</span>
            <span>{txt("请求", "Calls")}</span>
            <span>{txt("净增", "Gain")}</span>
          </div>
          {lanes.map(({ lane, tasks, gain, requests }) => (
            <div key={lane}>
              <span>{role(lane)}</span>
              <span
                aria-label={
                  tasks.filter((t) => t.decision === "accepted").length + " / " + tasks.length
                }
              >
                {tasks.map((t) => (
                  <i key={t.id} title={t.id + " · " + verdict(t)} className={t.decision} />
                ))}
              </span>
              <span>{requests}</span>
              <b>+{gain}</b>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

// All five newly completed pairs shared the same fallback reply in R34.
export function Cases() {
  const [index, setIndex] = useState(0);
  const pair = replay.pairs[index]!;
  const targeted = pair.id.startsWith("development-");
  return (
    <div className="rs-cases">
      <div className="rs-top">
        <Switch
          label={txt("选择回放题组", "Replay a pair")}
          items={[
            txt("开发 · 差旅", "Dev · Travel"),
            txt("开发 · 装订", "Dev · Binding"),
            txt("验证 · 采购", "Val · Supplies"),
            txt("测试 · 调研", "Test · Travel"),
            txt("测试 · 装订", "Test · Binding"),
          ]}
          value={index}
          select={setIndex}
        />
      </div>
      <div className="rs-case" aria-live="polite">
        <div>
          <div className="rs-tip">
            {targeted
              ? txt("第 35 轮指派的错题", "Assigned in R35")
              : txt(
                  "仅供事后回放，未发给 Agent",
                  "Held out from the agent · retrospective replay",
                )}{" "}
            <span>({pair.id})</span>
          </div>
          <b lang="zh-CN">{pair.question}</b>
          <div>
            {txt("前文规则　", "Earlier rule · ")}
            <span lang="zh-CN">{pair.rule}</span>
          </div>
        </div>
        <div className="rs-case-before">
          <div className="rs-case-header">
            <b>R34 · answer_routing</b>
            <span>{txt("两问均未通过", "Neither passed")} · 0/2</span>
          </div>
          <div lang="zh-CN">{replay.before}</div>
        </div>
        <div>
          <div className="rs-case-header">
            <b>R35 · followup</b>
            <span>{txt("两问均通过", "Both passed")} · 2/2</span>
          </div>
          <div className="rs-case-branches">
            {pair.conditions.map((input, i) => (
              <div key={input}>
                <b>
                  {i
                    ? txt("B　缺少条件，追问", "B · Ask for the missing detail")
                    : txt("A　条件齐全，直接回答", "A · Answer from context")}
                </b>
                <div lang="zh-CN">{input}</div>
                <div lang="zh-CN">{pair.replies[i]}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
