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
function RetainedPath({ index, select }: { index: number; select: (i: number) => void }) {
  const end = rounds[last]!.passes[0]!;
  const pass = rounds[index]!.passes[0]!;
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
      <div className="rs-steps">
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
        <i style={{ left: (100 * index) / last + "%", bottom: (100 * pass) / end + "%" }} />
        {rounds.map((row, i) => {
          const label = row.id + " · " + row.passes[0] + " / 240";
          return (
            <button
              key={row.id}
              type="button"
              tabIndex={-1}
              title={label}
              aria-label={label}
              aria-pressed={i === index}
              style={{ left: (100 * i) / last + "%", width: 100 / last + "%" }}
              onClick={() => select(i)}
            >
              {[0, 8, r22, last].includes(i) && <span>{row.id}</span>}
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
        <b>{txt("准备", "Prepare")}</b>
        <span>
          {txt(
            "固定评分规则，公开 240 道开发题，隔离验证集与测试集。",
            "Fix the grader, publish 240 development items and isolate both held-out splits.",
          )}
        </span>
      </div>
      <div className="rs-cycle">
        <div className="rs-top">
          <b>{txt("开发循环", "Development loop")}</b>
          <span>{txt("34 轮任务 · 32 次保留", "34 tasks · 32 kept")}</span>
        </div>
        <div className="rs-flow">
          {[
            [txt("选择错题", "Assign"), txt("读取上次反馈", "Read feedback")],
            [txt("修改代码", "Edit"), txt("并行开发与自检", "Edit and self-check")],
            [txt("逐个合入", "Retest"), txt("整机复测旧题", "Check the whole bot")],
            [txt("保留或撤回", "Decide"), txt("记录失分原因", "Log failures")],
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
              "保留的源码和失败记录一起进入下一批任务",
              "Carry code and feedback into the next batch",
            )}
          </span>
        </div>
      </div>
      <div className="rs-phase">
        <b>{txt("停止", "Stop")}</b>
        <span>
          {txt(
            "仅剩 4 次请求，无法为新任务预留 8 次。等所有任务结束，冻结候选清单。",
            "Four requests remain, too few to reserve eight. Wait for idle agents and freeze the shortlist.",
          )}
        </span>
      </div>
      <div className="rs-phase">
        <b>{txt("独立评测", "Evaluate")}</b>
        <span>
          {txt(
            "96 道验证题选版 → 锁定 R35 → 在 96 道测试题上盲测一次。",
            "Select on 96 validation items → lock R35 → test once on 96 items.",
          )}
        </span>
      </div>
      <div className="rs-phase">
        <b>{txt("事后回放", "Replay")}</b>
        <span>
          {txt(
            "回放全部 35 个记录点。验证和测试结果仅供分析，不再反馈给编码 Agent。",
            "Replay 35 checkpoints for analysis. Validation and test results stay outside the coding loop.",
          )}
        </span>
      </div>
    </div>
  );
}

export function Workflow() {
  const {
    ref,
    index,
    select,
    row: r,
    prev,
    marks,
    playback,
    info,
    running,
  } = useReplay("workflow", 5);
  const [mode, setMode] = useState(1);
  const offline = mode === 2;

  const keptBase = rounds
    .slice(0, Math.max(index, 1))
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
            ? index === 0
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
          <div key={r.id} className={running ? "rs-flow is-playing" : "rs-flow"}>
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
                <b>{index === last ? txt("冻结版本", "Freeze") : txt("↩ 下一步", "↩ Next")}</b>
                <span>
                  {index === last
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
              <RetainedPath index={index} select={select} />
              <div className="rs-top rs-transport">
                {marks}
                <span className="rs-tip">{txt("联动图 4、图 5", "Syncs with Figs. 4 and 5")}</span>
              </div>
              {playback}
              {info()}
            </>
          )}
        </>
      )}
    </div>
  );
}
