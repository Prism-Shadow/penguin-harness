/**
 * How long a command or a subagent's round ran, in the words of a tool result or a completion
 * report. The model has no clock of its own: without these it cannot tell a build that took ten
 * seconds from one that took ten minutes.
 */

/** A run time as text: `under 1 s`, `42 s`, `3 min 5 s`, `2 h 10 min`. */
export function runTimeText(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 1) return "under 1 s";
  if (seconds < 60) return `${seconds} s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return seconds % 60 === 0 ? `${minutes} min` : `${minutes} min ${seconds % 60} s`;
  const hours = Math.floor(minutes / 60);
  return minutes % 60 === 0 ? `${hours} h` : `${hours} h ${minutes % 60} min`;
}

/** From how long a run on (ms) the result of a finished call names its time: below that the time changes nothing the model does next. */
const NAMED_FROM_MS = 10_000;

/** ` after <time>` behind the exit of a finished call, empty for a short run. */
export function afterRunTime(ms: number): string {
  return ms < NAMED_FROM_MS ? "" : ` after ${runTimeText(ms)}`;
}
