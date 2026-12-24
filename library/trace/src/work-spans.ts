/**
 * Arithmetic on the time work was going on (trace.ts `WorkBefore`): spans of a Session's own
 * Tasks and of its subagents', kept disjoint so that what ran side by side is counted once.
 */
import type { WorkBefore } from "./trace.js";

type Span = readonly [number, number];

export function noWork(): WorkBefore {
  return { from: 0, ms: 0, spans: [], running: [] };
}

/** The union of `spans`: disjoint, oldest first. */
export function unionSpans(spans: readonly Span[]): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (const [start, end] of [...spans].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1);
    if (last !== undefined && start <= last[1]) last[1] = Math.max(last[1], end);
    else out.push([start, end]);
  }
  return out;
}

/** Adds spans; their part before `from` is left out, since it was summed up when `from` was set. */
export function addSpans(work: WorkBefore, spans: readonly Span[]): void {
  const after = spans
    .map(([start, end]): Span => [Math.max(start, work.from), end])
    .filter(([start, end]) => end > start);
  if (after.length > 0) work.spans = unionSpans([...work.spans, ...after]);
}

/** Adds subagents still at work, each once; as with spans, from `from` on. */
export function addRunning(work: WorkBefore, running: WorkBefore["running"]): void {
  for (const { sessionId, since } of running) {
    if (!work.running.some((known) => known.sessionId === sessionId)) {
      work.running.push({ sessionId, since: Math.max(since, work.from) });
    }
  }
}

/** Sums up everything before `from`; what reaches past it stays, and so does who is still at work. */
export function foldWork(work: WorkBefore, from: number): void {
  if (from <= work.from) return;
  const { spans, running } = work;
  const before = unionSpans([
    ...spans.map(([start, end]): Span => [start, Math.min(end, from)]),
    ...running.map(({ since }): Span => [since, from]),
  ]);
  for (const [start, end] of before) work.ms += Math.max(0, end - start);
  work.from = from;
  work.spans = [];
  work.running = [];
  addSpans(work, spans);
  addRunning(work, running);
}
