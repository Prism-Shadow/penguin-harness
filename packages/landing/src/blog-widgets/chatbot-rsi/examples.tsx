import { useState } from "react";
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

export function Dataset() {
  const [split, setSplit] = useState(0);
  const [option, setOption] = useState(0);
  const counts = split ? [48, 30, 18] : [120, 75, 45];
  const labels = [
    txt("多轮对话", "Multi-turn"),
    txt("单轮客观题", "Objective"),
    txt("日常交流", "Everyday"),
  ];
  const total = totals.passes[split]!;
  return (
    <>
      <div className="rs-top">
        <Switch label={txt("题库", "Split")} items={names()} value={split} select={setSplit} />
        <span>
          {total} {txt("题，", "items, ")}
          {totals.points[split]} {txt("个得分点", "keypoints")}
        </span>
      </div>
      <div className="rs-stack">
        {counts.map((n, i) => (
          <div key={i} style={{ flex: n, backgroundColor: i === 1 ? "var(--mid)" : colors[i] }}>
            {n}
          </div>
        ))}
      </div>
      <div className="rs-top">
        {labels.map((name, i) => (
          <span key={i}>
            <i style={{ color: colors[i] }}>●</i> {name} {counts[i]}
          </span>
        ))}
      </div>
      <div className="rs-rule">
        <div className="rs-top">
          <b>{txt("满 150 元减 30 元", "¥30 off orders of ¥150 or more")}</b>
          <Switch
            label={txt("加购商品", "Add item")}
            items={[txt("猫砂 ¥32", "Litter ¥32"), txt("逗猫棒 ¥18", "Toy ¥18")]}
            value={option}
            select={setOption}
          />
        </div>
        <div className="rs-trail" aria-live="polite">
          <span>128 + {option ? 18 : 32}</span>→<span>{option ? "146 < 150" : "160 ≥ 150"}</span>→
          <span>{option ? txt("无优惠", "No discount") : "− ¥30"}</span>→
          <b>
            {txt("实付", "Pay")} ¥{option ? 146 : 130}
          </b>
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
  ["多轮缺项追问", "Clarification", 10, 5, true],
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
            txt("测试下降 6", "Drop 6"),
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
      let tasks = 0,
        kept = 0,
        requests = 0,
        gain = 0;
      rounds.forEach((r, i) => {
        if (r.lane !== lane) return;
        tasks++;
        kept += Number(r.decision === "accepted");
        requests += r.requests - previous(i).requests;
        gain += r.passes[0]! - previous(i).passes[0]!;
      });
      return { lane, tasks, kept, requests, gain };
    })
    .sort((a, b) => b.gain - a.gain);
  return (
    <>
      <div className="rs-top">
        <Switch
          label={txt("统计维度", "Breakdown")}
          items={[txt("多轮成对", "Pairs"), txt("模块增益", "Gains"), txt("模型请求", "Requests")]}
          value={view}
          select={setView}
        />
        {view === 0 ? (
          <span className="rs-pairs">
            <i style={{ color: colors[0] }}>●</i> {txt("至少一问", "At least one")}
            <i style={{ color: colors[2] }}>●</i> {txt("两问均通过", "Both")}
          </span>
        ) : (
          <span>{txt("保留 / 任务", "Kept / tasks")}</span>
        )}
      </div>
      {view === 0
        ? names().map((name, i) => (
            <div key={i} className="rs-barrow">
              <b>{name}</b>
              <div>
                {[end.partial[i]!, end.pairs[i]!].map((n, j) => (
                  <div key={j} className="rs-bar">
                    <span
                      style={{
                        width: (n / totals.pairs[i]!) * 100 + "%",
                        backgroundColor: colors[j * 2],
                      }}
                    />
                    {n}/{totals.pairs[i]} ({percent((n / totals.pairs[i]!) * 100)})
                  </div>
                ))}
              </div>
            </div>
          ))
        : lanes.map((r) => (
            <div key={r.lane} className="rs-barrow">
              <b>{role(r.lane)}</b>
              <div className="rs-bar">
                <span
                  style={{
                    width: (view === 1 ? r.gain / 36 : r.requests / 56) * 75 + "%",
                    backgroundColor: colors[view === 1 ? 0 : 2],
                  }}
                />
                {view === 1 ? "+" + r.gain : r.requests}
                <small>
                  {r.kept}/{r.tasks}
                </small>
              </div>
            </div>
          ))}
    </>
  );
}

const turns = [
  ["你看过《白夜》吗", "我没法真看剧，不过《白夜》听着挺有故事感，讲啥的呀？"],
  ["你看过什么电影", "我没法看电影，不过悬疑、科幻都能聊，你爱看哪类？"],
  ["你听过什么音乐", "我没法真听歌，不过流行和纯音乐都能聊，你在听哪首？"],
  ["《夜之向日葵》", "《夜之向日葵》这名字好温暖好听，是纯音乐还是歌呀？"],
];
export function Cases() {
  const [panel, setPanel] = useState(0);
  const [choice, setChoice] = useState(0);
  const labels = [
    [
      txt("收音麦", "Mic"),
      txt("三脚架", "Tripod"),
      txt("车费 A", "Fare A"),
      txt("车费 B", "Fare B"),
    ],
    ["R06", "R09"],
    ["01", "02", "03", "04"],
  ];
  const data = [
    ["那我去哪儿领它，押金交多少？", "您要借的收音麦在媒体楼105室，押金120元。"],
    ["那我去哪儿领它，押金交多少？", "您要借的三脚架在学生活动中心203室，押金50元。"],
    ["那今天早上这趟我下车给你转多少车费？", "按要是赶时间走机场高速来算，每人22元。"],
    ["那今天早上这趟我下车给你转多少车费？", "这个我先记着了，你再多说点背景，我帮你一起理理。"],
  ];
  const dialog = (panel === 2 ? turns : data)[choice]!;
  return (
    <>
      <div className="rs-top">
        <Switch
          label={txt("案例类型", "Case")}
          items={[
            txt("配对题", "Pairs"),
            txt("回归检查", "Regression"),
            txt("连续对话", "Conversation"),
          ]}
          value={panel}
          select={(i) => {
            setPanel(i);
            setChoice(0);
          }}
        />
        <Switch
          label={txt("切换示例", "Example")}
          items={labels[panel]!}
          value={choice}
          select={setChoice}
        />
      </div>
      {panel === 1 ? (
        <>
          <div className="rs-trail">
            <span>
              {txt("原版", "Before")} {choice ? 27 : 20}
            </span>
            →<span>+5</span>→<span>{choice ? "−0" : "−1"}</span>→
            <span>
              {txt("候选", "Candidate")} {choice ? 32 : 24}
            </span>
          </div>
          <div className="rs-note">
            {choice
              ? txt(
                  "保留 32 题。常识模块让出个人建议请求，旧题没有失分。",
                  "Keep 32. Knowledge defers advice with no regression.",
                )
              : txt(
                  "撤回，仍为 20 题。复习计划被误判为常识提问。",
                  "Revert to 20. Exam advice was mistaken for a factual query.",
                )}
          </div>
        </>
      ) : (
        <div className="rs-chat" aria-live="polite">
          <div className="rs-bubble right">{dialog[0]}</div>
          <div className="rs-bubble">{dialog[1]}</div>
          <div className="rs-top">
            {panel === 2
              ? txt("第 " + (choice + 1) + " 轮", "Turn " + (choice + 1))
              : txt("模块优先级 ", "Routing priority ") + (choice === 3 ? "0.15" : "1.00")}
            <b style={{ color: panel === 0 && choice === 3 ? colors[1] : colors[2] }}>
              {panel === 0 && choice === 3
                ? txt("未通过，缺少路线追问", "Failed, missing route question")
                : txt("✓ 通过", "✓ Passed")}
            </b>
          </div>
        </div>
      )}
    </>
  );
}
