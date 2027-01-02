import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { SitePlaybackButton } from "@prismshadow/penguin-ui/site";
import { useVisibleActivity } from "../../lib/visible-activity";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { totals, Switch, delta, last, previous, role, rounds, txt, verdict, r22 } from "./common";

type Selection = { index: number | null; playing?: string };
const Shared = createContext<{ selection: Selection; update: (next: Selection) => void } | null>(
  null,
);

export function ReplayProvider({ children }: { children: ReactNode }) {
  const [selection, update] = useState<Selection>({ index: null });
  return <Shared.Provider value={{ selection, update }}>{children}</Shared.Provider>;
}

// Each panel has a useful starting view. A selection links the workflow and both charts.
export function useReplay(id: string, start: number) {
  const shared = useContext(Shared);
  if (!shared) throw new Error("Missing Chatbot-RSI replay provider");
  const { selection, update } = shared;
  const { ref, active } = useVisibleActivity<HTMLDivElement>();
  const reduced = usePrefersReducedMotion();
  const index = selection.index ?? start;
  const running = selection.playing === id;
  const [slow, setSlow] = useState(reduced);
  const select = (i: number) => update({ index: Math.min(last, Math.max(0, i)) });
  useEffect(() => {
    if (!running || !active) return;
    const next = index + 1;
    const timer = window.setTimeout(
      () => update({ index: next, playing: next === last ? undefined : id }),
      (slow ? 2400 : 1200) * ([5, r22, 32].includes(index) ? 1.6 : 1),
    );
    return () => window.clearTimeout(timer);
  }, [active, id, index, reduced, running, slow, update]);
  const row = rounds[index]!;
  const prev = previous(index);
  const playback = (
    <div className="rs-controls">
      <SitePlaybackButton
        paused={!running}
        labels={{
          play: index === last ? txt("重新播放", "Replay") : txt("播放", "Play"),
          pause: txt("暂停", "Pause"),
        }}
        onPausedChange={(paused) =>
          paused ? select(index) : update({ index: index === last ? 0 : index, playing: id })
        }
      />
      <button
        type="button"
        className="rs-arrow"
        disabled={!index}
        aria-label={txt("上一轮", "Previous round")}
        onClick={() => select(index - 1)}
      >
        ‹
      </button>
      <input
        aria-label={txt("选择实验轮次", "Select round")}
        type="range"
        min={0}
        max={last}
        style={{ backgroundSize: (100 * index) / last + "% 3px, 100% 3px" }}
        value={index}
        aria-valuetext={row.id}
        onChange={(e) => select(+e.target.value)}
      />
      <button
        type="button"
        className="rs-arrow"
        disabled={index === last}
        aria-label={txt("下一轮", "Next round")}
        onClick={() => select(index + 1)}
      >
        ›
      </button>
      <button
        type="button"
        className="rs-speed"
        aria-label={txt("切换播放速度", "Toggle speed")}
        onClick={() => setSlow(!slow)}
      >
        {slow ? "0.5×" : "1×"}
      </button>
    </div>
  );
  const marks = (
    <div className="rs-options rs-marks" role="group" aria-label={txt("关键轮次", "Key rounds")}>
      {[0, 5, 8, r22, 32, last].map((i) => (
        <button key={i} type="button" aria-pressed={index === i} onClick={() => select(i)}>
          {rounds[i]!.id}
        </button>
      ))}
    </div>
  );
  const info = (at = index) => {
    const row = rounds[at]!;
    const prev = previous(at);
    return (
      <div className="rs-note" aria-live={running ? "off" : "polite"}>
        <div className="rs-meta">
          <b>
            {row.id} {role(row.lane)}
          </b>
          {at > 0 && <span className={"rs-status " + row.decision}>{verdict(row)}</span>}
          <span>
            {txt("本轮请求", "Requests this round")} {row.requests - prev.requests} {txt("次", "")}
          </span>
        </div>
        <div>{txt(row.note[0]!, row.note[1]!)}</div>
      </div>
    );
  };
  return { ref, index, select, row, prev, marks, playback, info, running };
}

// The x axis counts recorded snapshots. R02 was skipped, so use the index, not the label.
function RetainedPath({
  index,
  hovering,
  select,
  onHover,
}: {
  index: number;
  hovering: boolean;
  select: (i: number) => void;
  onHover: (i: number | null) => void;
}) {
  const end = rounds[last]!.passes[0]!;
  const row = rounds[index]!;
  const pass = row.passes[0]!;
  const gain = pass - previous(index).passes[0]!;
  const path = (to: number) =>
    "M0 " +
    end +
    rounds
      .slice(1, to + 1)
      .map((r, i) => " H" + (i + 1) + " V" + (end - r.passes[0]!))
      .join("");
  return (
    <div className="rs-history">
      <div className="rs-top">
        <b>{txt("保留版 · 开发集累计通过", "Retained development passes")}</b>
        <span>
          <b>
            {pass} / {totals.passes[0]}
          </b>
          {index === 0
            ? txt("起点", "Start")
            : !gain
              ? txt("本轮持平", "Unchanged")
              : txt("本轮 ", "Round ") + delta(gain)}
        </span>
      </div>
      <div
        className="rs-steps"
        onPointerLeave={() => onHover(null)}
        onPointerCancel={() => onHover(null)}
      >
        <svg aria-hidden="true" viewBox={`0 0 ${last} ${end}`} preserveAspectRatio="none">
          {[0, end / 2, end].map((y) => (
            <path
              key={y}
              d={`M0 ${y}H${last}`}
              stroke="var(--edge)"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <path
            d={path(last)}
            fill="none"
            vectorEffect="non-scaling-stroke"
            stroke="var(--rule)"
            strokeWidth="2"
          />
          <path
            d={path(index)}
            fill="none"
            vectorEffect="non-scaling-stroke"
            stroke="var(--blue)"
            strokeWidth="2.5"
          />
          <path
            d={`M${index} 0V${end}`}
            stroke="var(--blue)"
            strokeDasharray="3 4"
            opacity=".5"
            vectorEffect="non-scaling-stroke"
          />
        </svg>
        {[0, end / 2, end].map((n) => (
          <span key={n} style={{ bottom: (100 * n) / end + "%" }}>
            {n}
          </span>
        ))}
        {rounds.map((r, i) =>
          r.decision === "regression" || r.decision === "invalid" ? (
            <em
              key={r.id + "-mark"}
              className="rs-step-skip"
              aria-hidden="true"
              style={{ left: (100 * i) / last + "%", bottom: (100 * r.passes[0]!) / end + "%" }}
            />
          ) : null,
        )}
        <i style={{ left: (100 * index) / last + "%", bottom: (100 * pass) / end + "%" }} />
        {hovering && (
          <strong
            className="rs-step-pill"
            aria-hidden="true"
            style={{ left: Math.max(6, Math.min(94, (100 * index) / last)) + "%" }}
          >
            {row.id}
          </strong>
        )}
        {rounds.map((r, i) => {
          const label = r.id + " · " + r.passes[0] + " / 240";
          return (
            <button
              key={r.id}
              type="button"
              tabIndex={-1}
              title={label}
              aria-label={label}
              aria-pressed={i === index}
              style={{ left: (100 * i) / last + "%", width: 100 / last + "%" }}
              onPointerEnter={(e) => {
                if (e.buttons === 1) {
                  onHover(null);
                  select(i);
                } else if (e.pointerType === "mouse") onHover(i);
              }}
              onClick={() => {
                onHover(null);
                select(i);
              }}
            >
              {[0, 8, r22, last].includes(i) && <span>{r.id}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Method() {
  return (
    <div className="rs-method">
      <div className="rs-phase">
        <b>{txt("人定目标", "Human sets goal")}</b>
        <span>
          {txt(
            "固定评分规则，公开 240 道开发题，封存验证集与测试集，给出一份研究目标——此后不再手写规则。",
            "Fix the grader, publish 240 dev items, seal held-out splits, and give one research brief—no hand-written rules after launch.",
          )}
        </span>
      </div>
      <div className="rs-cycle">
        <div className="rs-top">
          <b>{txt("Agent 自动研究循环", "Autonomous research loop")}</b>
          <span>{txt("6 个角色 · 34 轮任务 · 32 次保留", "6 roles · 34 tasks · 32 kept")}</span>
        </div>
        <div className="rs-flow">
          {[
            [txt("读错题提假设", "Hypothesize"), txt("结合历史失败笔记", "Read failures & notes")],
            [txt("写代码与自检", "Code & check"), txt("最多 4 路并行验证", "Edit & self-check")],
            [txt("整机零回归", "Zero-regression"), txt("逐个合入复测旧题", "Retest all 240 + 45")],
            [
              txt("沉淀研究记忆", "Record memory"),
              txt("保留源码与失败归因", "Keep code & lessons"),
            ],
          ].map(([action, note], i) => (
            <div key={action} className="rs-stage">
              <b>
                {i + 1}. {action}
              </b>
              <span>{note}</span>
            </div>
          ))}
        </div>
        <div className="rs-return">
          <span>
            {txt(
              "被撤回的改动不丢弃教训：失败原因写进笔记，喂给下一轮",
              "Reverted code still leaves failure notes for the next round",
            )}
          </span>
        </div>
      </div>
      <div className="rs-phase">
        <b>{txt("自动收口", "Freeze")}</b>
        <span>
          {txt(
            "结算到 260/264 次请求时，剩余额度不足以再开任务，自动冻结候选清单。",
            "At 260 of 264 requests, four remain—too few for a new task—so the shortlist freezes.",
          )}
        </span>
      </div>
      <div className="rs-phase">
        <b>{txt("独立盲测", "Blind test")}</b>
        <span>
          {txt(
            "96 道验证题选出 R35 并锁定 → 96 道测试题只盲测一次，绝不回传开发循环。",
            "Select and lock R35 on 96 validation items → test once on 96 held-out items.",
          )}
        </span>
      </div>
      <div className="rs-phase">
        <b>{txt("诊断与报告", "Diagnose & report")}</b>
        <span>
          {txt(
            "事后回放 35 个版本，定位 R22 剪刀差拐点、分析 14 类拟合状态并输出双语报告。",
            "Replay all 35 checkpoints, locate the R22 gap inflection, and generate bilingual reports.",
          )}
        </span>
      </div>
    </div>
  );
}

export function Workflow() {
  const { ref, index, select, marks, playback, info, running } = useReplay("workflow", 5);
  const [mode, setMode] = useState(1);
  const [hover, setHover] = useState<number | null>(null);
  useEffect(() => setHover(null), [running, index, mode]);
  const offline = mode === 2;
  const seen = running ? index : (hover ?? index);
  const r = rounds[seen]!;
  const prev = previous(seen);

  const keptBase = rounds
    .slice(0, Math.max(seen, 1))
    .reverse()
    .find((s) => s.decision === "accepted" || s.decision === "baseline")!;
  const stages = offline
    ? [
        [
          txt("对话历史", "History"),
          txt("借三脚架", "Tripod"),
          txt("去哪儿领它？", "Where to collect it?"),
        ],
        [
          txt("状态提取", "Read state"),
          txt("三脚架", "Tripod"),
          txt("203 室，50 元", "Room 203, ¥50"),
        ],
        [
          txt("候选回复", "Select reply"),
          txt("对话状态", "State"),
          txt("优先级 1.00", "Priority 1.00"),
        ],
        [
          txt("离线输出", "Offline reply"),
          txt("203 室", "Room 203"),
          txt("押金 50 元", "Deposit ¥50"),
        ],
      ]
    : [
        [txt("复测基线", "Retest base"), keptBase.id, prev.passes[0] + " / 240"],
        [
          txt("编码任务", "Coding task"),
          role(r.lane),
          txt("模型请求 ", "Requests ") + (r.requests - prev.requests),
        ],
        [
          txt("候选版复测", "Candidate"),
          r.candidate === null ? "—" : r.candidate + " / 240",
          r.candidate === null
            ? seen === 0
              ? txt("尚未开发", "Not started")
              : txt("无有效提交", "No commit")
            : r.decision === "regression"
              ? txt("新增 5，失分 1", "5 fixed, 1 lost")
              : txt("净增 ", "Net ") + delta(r.passes[0]! - prev.passes[0]!),
        ],
        [txt("保留版", "Retained"), r.passes[0] + " / 240", verdict(r)],
      ];
  return (
    <div ref={ref}>
      <div className="rs-top">
        <Switch
          items={[
            txt("实验全程", "Overview"),
            txt("逐轮回放", "Rounds"),
            txt("离线作答", "Offline"),
          ]}
          value={mode}
          label={txt("实验流程", "Mode")}
          select={(i) => {
            setMode(i);
            if (running) select(index);
          }}
        />
        {mode === 1 && (
          <div className="rs-time">
            <b>{r.id}</b>
            <span>
              {r.requests} {txt("次请求", "requests")}
            </span>
          </div>
        )}
      </div>
      {mode === 0 ? (
        <Method />
      ) : (
        <>
          <div key={running ? r.id : "flow"} className={running ? "rs-flow is-playing" : "rs-flow"}>
            {stages.map(([title, value, detail], i) => (
              <div key={title} className="rs-stage">
                <span>
                  {i + 1}. {title}
                </span>
                <b>{value}</b>
                <span>{detail}</span>
              </div>
            ))}
          </div>
          {offline ? (
            <div className="rs-note">
              {txt("最终版回复", "Final reply")}　您要借的三脚架在学生活动中心203室，押金50元。
            </div>
          ) : (
            <>
              <div className="rs-feedback">
                <b>{seen === last ? txt("冻结版本", "Freeze") : txt("↩ 下一步", "↩ Next")}</b>
                <span>
                  {seen === last
                    ? txt(
                        "冻结候选清单 → 验证集选版 → 锁定后盲测一次",
                        "Freeze shortlist → select on validation → lock and test once",
                      )
                    : r.decision === "regression"
                      ? txt(
                          "沿用 R05。把被抢答的复习计划题记入常识模块的反馈，R09 再次处理。",
                          "Keep R05. Record the exam question for the knowledge agent to revisit in R09.",
                        )
                      : r.decision === "invalid"
                        ? txt(
                            "沿用 R32。没有可复测的提交，已通过的题目保持不变。",
                            "Keep R32. No candidate was available to retest.",
                          )
                        : txt(
                            "从保留版的错题中选取下一批任务，已通过的题目继续参与复测。",
                            "Use remaining failures for the next batch and retest all previous passes.",
                          )}
                </span>
              </div>
              <RetainedPath
                index={seen}
                hovering={!running && hover !== null}
                select={select}
                onHover={(i) => {
                  if (!running) setHover(i);
                }}
              />
              <div className="rs-top rs-transport">
                {marks}
                <span className="rs-tip">{txt("联动图 4、图 5", "Syncs with Figs. 4 and 5")}</span>
              </div>
              {playback}
              {info(seen)}
            </>
          )}
        </>
      )}
    </div>
  );
}
