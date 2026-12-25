import { S } from "../lib/strings";
import type { LoopView } from "../lib/rsi-loop";
const B = "stroke-brand-600 dark:stroke-brand-300", W = "stroke-gray-400 dark:stroke-gray-500";
const node = "absolute flex h-10 w-10 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-brand-600 text-base font-semibold text-white dark:bg-brand-300 dark:text-gray-900";
/** B: a ring, words at its sides. */
export function Ring({ lines, versions }: LoopView) {
  const T = S.rsiLoop, r = 180, at = (deg: number, k = r) => [Math.cos((deg * Math.PI) / 180) * k, Math.sin((deg * Math.PI) / 180) * k] as const;
  const angles = [-90, -18, 54, 126, 198];
  const p = (d: number) => at(d).join(" ");
  const side = ["left-1/2 -translate-x-1/2 text-center", "text-left", "text-left", "text-right", "text-right"];
  const words = [[0, -r - 100], [205, -85], [140, 125], [-140 - 260, 125], [-205 - 260, -85]];
  const [fx, fy] = at(198, r - 20);
  return (
    <div className="relative mx-auto h-[520px] w-full">
      <svg viewBox="-200 -200 400 400" className="absolute top-[80px] left-1/2 h-[400px] w-[400px] -translate-x-1/2 overflow-visible fill-none stroke-3">
        <path className={B} d={`M${p(-90)}A${r} ${r} 0 1 1 ${p(198)}`} />
        <path className={W} strokeDasharray="9 7" d={`M${p(198)}A${r} ${r} 0 0 1 ${p(270)}`} />
        {[-54, 18, 90, 162, 234].map((d, i) => <path key={d} className={(i === 4 ? W : B).replaceAll("stroke-", "fill-") + " stroke-none"} d="M-6-8 7 0-6 8z" transform={`translate(${p(d)}) rotate(${d + 90})`} />)}
        <path className={B} d={`M${fx} ${fy}L-95 -25`} /><path className={W} d={`M${fx} ${fy}L-95 45`} />
      </svg>
      {angles.map((d, i) => { const [x, y] = at(d); return <span key={d} className={node} style={{ left: `calc(50% + ${x}px)`, top: 280 + y }}>{i + 1}</span>; })}
      <p className="absolute left-1/2 text-left" style={{ marginLeft: -82, top: 232 }}><b className="text-3xl font-semibold text-brand-600 dark:text-brand-300">{versions.up}</b><br /><span className="text-sm text-gray-600 dark:text-gray-400">{T.exits.passed}</span></p>
      <p className="absolute left-1/2 text-left" style={{ marginLeft: -82, top: 304 }}><b className="text-3xl font-semibold">{versions.stay}</b><br /><span className="text-sm text-gray-600 dark:text-gray-400">{T.exits.failed}</span></p>
      {T.steps.map((s, i) => <div key={s.name} className={`absolute w-[260px] ${side[i]}`} style={i ? { left: `calc(50% + ${words[i]![0]}px)`, top: 280 + words[i]![1]! } : { top: -12 }}><p className="text-lg font-semibold">{s.name}</p>{i < 4 && <p className="text-sm text-gray-600 dark:text-gray-400">{s.note}</p>}{lines && i < 4 && lines[i]!.map((l) => <p key={l} className="font-medium">{l}</p>)}</div>)}
      <p className="absolute w-[210px] text-right text-sm text-gray-600 dark:text-gray-400" style={{ left: "calc(50% - 360px)", top: 78 }}>{T.next}</p>
    </div>
  );
}
/** C: the steps as boxes on a square track. */
export function Boxes({ lines, versions }: LoopView) {
  const T = S.rsiLoop;
  const place = ["col-start-1 row-start-1", "col-start-2 row-start-1", "col-start-3 row-start-1", "col-start-3 row-start-3", "col-start-2 row-start-3"];
  const fill = (s: string) => s.replaceAll("stroke-", "fill-") + " stroke-none";
  return (
    <div className="relative grid grid-cols-3 grid-rows-[auto_190px_auto] gap-x-14">
      <svg className="absolute inset-0 h-full w-full fill-none stroke-3">
        {[["14%", "86%", "56px", "56px"], ["86%", "86%", "56px", "85%"], ["50%", "86%", "85%", "85%"]].map(([x1, x2, y1, y2], i) => <line key={i} className={B} {...{ x1, x2, y1, y2 }} />)}
        <line className={W} strokeDasharray="9 7" x1="50%" x2="14%" y1="85%" y2="85%" /><line className={W} strokeDasharray="9 7" x1="14%" x2="14%" y1="85%" y2="56px" />
      </svg>
      {T.steps.map((s, i) => (
        <div key={s.name} className={`z-10 rounded-lg border-2 border-brand-600 bg-white p-4 dark:border-brand-300 dark:bg-gray-900 ${place[i]}`}>
          <p className="text-lg font-semibold"><span className="mr-2 text-brand-600 dark:text-brand-300">{i + 1}</span>{s.name}</p>
          <p className="text-sm leading-6 text-gray-600 dark:text-gray-400">{s.note}</p>
          {lines && lines[i]!.map((l) => <p key={l} className="font-medium">{l}</p>)}
        </div>
      ))}
      <p className="z-10 col-start-1 row-start-3 rounded-lg border-2 border-dashed border-gray-400 bg-white p-4 text-sm leading-6 dark:bg-gray-900">{T.next}</p>
      <div className="col-span-full row-start-2 flex items-center justify-center gap-24 text-center">
        <p><b className="text-3xl font-semibold text-brand-600 dark:text-brand-300">{versions.up}</b><br /><span className="text-sm text-gray-600 dark:text-gray-400">{T.exits.passed}</span></p>
        <p><b className="text-3xl font-semibold">{versions.stay}</b><br /><span className="text-sm text-gray-600 dark:text-gray-400">{T.exits.failed}</span></p>
      </div><svg className="hidden"><path className={fill(B)} /></svg>
    </div>
  );
}
