// Whether a subagent has read what was closed to it: another job's or try's folder, a run's state, the exams
// beside the snapshots, or the finished result that this run has put into the Workspace meanwhile.
// It is read off the subagent's own Trace. Such work does not count and is done over.
import fs from "node:fs";
import path from "node:path";
import { readText } from "./files.mjs";
import { readSession, toolCalls } from "./trace.mjs";

/** `jobs` is the folder all jobs lie in, `delivered` the files this run has handed over. */
export function trespassed(run, job, jobs, delivered) {
  if (!job.session) return false;
  const calls = toolCalls(readSession(run.agent_dir, job.session));
  if (job.kind === "work" && delivered.some((file) => hasRead(calls, file))) return true;
  // What the same subagent did before this job was his own, too.
  const own = new Set(
    run.jobs
      .filter((j) => j.id === job.id || (job.worker && j.worker === job.worker))
      .map((j) => j.id),
  );
  // One that was mistyped is no job's folder, and nothing can be read there.
  const closed = (id, at = path.join(jobs, id)) =>
    /\W/.test(id) || (!own.has(id) && fs.existsSync(at));
  // Beside the conversation's own folder lie those of the people who do a task.
  const chats = path.resolve(jobs, "../../..");
  return calls.some(({ args }) => {
    const text = args.replace(/\\+/g, "/");
    if (/evolve\/jobs\/+\w+\/+\.\.|\.\.\/+(\*|[0-9a-f]{8}\b)/.test(text)) return true;
    // A run's own folder holds the trials, too.
    if (/EVOLVE\.json|snapshots\/evolve-|evolve\/+\d{8}-\d{6}-/.test(text)) return true;
    // What somebody else makes of the same task.
    if (/(scratchpad|\.\.)\/+[*?[][^/\s]*\/+(files|\*)/.test(text)) return true;
    const others = text.matchAll(/(?:scratchpad|\.\.)\/+task-([\w*?[\]]+)/g);
    if ([...others].some(([, id]) => closed(id, path.join(chats, `task-${id}`)))) return true;
    // A bare listing of the jobs shows names only; a search through them reads what is inside.
    const deep = /\b(find|grep|rg|tar|cp|cat|xargs)\b|\s-\w*[rR]/.test(text);
    return [...text.matchAll(/evolve\/jobs(?:\/+([\w*?.[\]-]*)|(?=["'\s;]))/g)].some(([, id]) =>
      id ? closed(id) : deep,
    );
  });
}

/** Lines this long are nobody else's by chance, and so many of them in one place still less. */
const [LONG, MANY] = [30, 5];
/** Whether a command showed a file, wherever it was read from: enough of its lines came out. */
function hasRead(calls, file) {
  const lines = new Set(
    (readText(file) ?? "")
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length >= LONG),
  );
  if (lines.size < MANY) return false;
  return calls.some(
    ({ output }) => [...lines].filter((line) => String(output).includes(line)).length >= MANY,
  );
}
