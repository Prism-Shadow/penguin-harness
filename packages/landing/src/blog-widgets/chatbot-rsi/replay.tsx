import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { SitePlaybackButton } from "@prismshadow/penguin-ui/site";
import { useVisibleActivity } from "../../lib/visible-activity";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import {
  colors,
  names,
  totals,
  Switch,
  delta,
  last,
  previous,
  role,
  rounds,
  txt,
  verdict,
  r22,
} from "./common";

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
  const [offline, setOffline] = useState(false);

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
        [txt("当前版本", "Starting point"), keptBase.id, prev.passes[0] + " / 240"],
        [
          txt("编码任务", "Coding task"),
          role(r.lane),
          txt("模型请求 ", "Requests ") + (r.requests - prev.requests),
        ],
        [
          txt("候选版复测", "Candidate"),
          r.candidate === null ? "—" : r.candidate + " / 240",
          r.candidate === null
            ? txt("无有效提交", "No commit")
            : r.decision === "regression"
              ? txt("新增 5，改错 1", "5 fixed, 1 lost")
              : txt("净增 ", "Net ") + delta(r.passes[0]! - prev.passes[0]!),
        ],
        [txt("保留版", "Retained"), r.passes[0] + " / 240", verdict(r)],
      ];
  return (
    <div ref={ref}>
      <div className="rs-top">
        <SwitchLocal
          offline={offline}
          onSelect={(i) => {
            setOffline(Boolean(i));
            select(index);
          }}
        />
        {!offline && (
          <div className="rs-time">
            <b>{r.id}</b>
            <span>
              {r.requests} {txt("次请求", "requests")}
            </span>
          </div>
        )}
      </div>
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
          <svg aria-hidden="true" viewBox="0 0 680 42" className="rs-loop">
            <path
              d="M605 0v13q0 10 -10 10H84q-10 0 -10 -10V3m-5 6 5-6 5 6"
              fill="none"
              stroke="var(--rule)"
              strokeWidth="1.3"
            />
            <rect x="223" y="9" width="234" height="28" fill="var(--paper)" />
            <text textAnchor="middle" x="340" y="27" fill="var(--muted)" fontSize="13">
              {txt("保留的代码进入下一轮", "Use retained code in the next round")}
            </text>
          </svg>
          <div className="rs-top rs-gains">
            <b>{txt("各轮开发集净增题数", "Net development gains")}</b>
            <span className="rs-tip">{txt("点选柱形查看该轮", "Select a bar for details")}</span>
          </div>
          <div className="rs-roundbars">
            {rounds.map((it, i) => {
              const gain = it.passes[0]! - previous(i).passes[0]!;
              const title = it.id + ", " + role(it.lane) + ", " + verdict(it) + ", " + delta(gain);
              return (
                <button
                  type="button"
                  key={it.id}
                  title={title}
                  aria-label={title}
                  aria-pressed={i === index}
                  onClick={() => select(i)}
                  className={it.decision + (i > index ? " future" : "")}
                >
                  {i === index && <b>{delta(gain)}</b>}
                  <span style={{ height: Math.max(4, (100 * gain) / 11) + "%" }} />
                </button>
              );
            })}
          </div>
          <div className="rs-top rs-totals">
            {names().map((name, i) => (
              <span key={name}>
                <i style={{ color: colors[i] }}>●</i> {name}{" "}
                <b>
                  {r.passes[i]}/{totals.passes[i]}
                </b>
              </span>
            ))}
          </div>
          <div className="rs-top rs-transport">
            {marks}
            <span className="rs-tip">{txt("联动图 4、图 5", "Syncs with Figs. 4 and 5")}</span>
          </div>
          {playback}
          {info()}
        </>
      )}
    </div>
  );
}
function SwitchLocal({ offline, onSelect }: { offline: boolean; onSelect: (i: number) => void }) {
  return (
    <Switch
      items={[txt("开发迭代", "Development"), txt("离线作答", "Offline")]}
      value={+offline}
      select={onSelect}
      label={txt("实验流程", "Mode")}
    />
  );
}
