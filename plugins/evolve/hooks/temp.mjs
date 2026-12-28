// Files that subagents leave in the machine's folders for temporary files. All of them share these,
// so whoever finds a program or a test there that another one of the run has written, and uses it,
// has not worked by himself. A name alone tells nothing: many call their own script `test.py`. In
// doubt the file is his own, for a wrong verdict costs the work of a whole step.
import path from "node:path";
import { isIn, roots, tempCall } from "./temp-calls.mjs";
import { readSession, toolCalls } from "./trace.mjs";

const isPattern = (file) => file.includes("*");
/** Whether `file` is what was written at `at`, lies in it, or beside it in a folder of his. */
function covers(at, file) {
  const escaped = at.replace(/[.+^${}()|[\]\\]/g, "\\$&").replaceAll("*", "[^/]*");
  if (new RegExp(`^${escaped}(/|$)`).test(file)) return true;
  const dir = path.posix.dirname(at);
  return !roots().includes(dir) && !roots().some((root) => isIn(root, dir)) && isIn(file, dir);
}

/** The file another one of the run had written there, and this subagent used without having written it. */
export function borrowed(run, job) {
  if (!job.session) return null;
  const own = [run.agent_dir, run.workspace, run.copy].filter(Boolean);
  const isTemp = (file) =>
    roots().some((dir) => isIn(file, dir)) && !own.some((dir) => isIn(file, dir));
  const elsewhere = (text) => own.reduce((rest, dir) => rest.replaceAll(dir, ""), text);
  /** The calls that name such a folder; nearly nobody has any. */
  const callsOf = (session) =>
    toolCalls(readSession(run.agent_dir, session)).filter(({ args }) => {
      const text = elsewhere(args.replaceAll("\\\\", "/"));
      return roots().some((dir) => text.includes(dir));
    });
  const mine = callsOf(job.session);
  if (mine.length === 0) return null;
  const theirs = run.jobs
    .filter((j) => j.session && j.session !== job.session)
    .flatMap((j) => callsOf(j.session))
    .flatMap((call) => tempCall(call, isTemp).wrote.map((file) => ({ at: call.at, file })))
    .filter(({ file }) => !isPattern(file));
  if (theirs.length === 0) return null;
  const his = [];
  for (const call of mine) {
    const { wrote, perhaps, takes } = tempCall(call, isTemp);
    his.push(...wrote, ...perhaps);
    const found = theirs.find(
      ({ at, file }) => at <= call.at && !his.some((own) => covers(own, file)) && takes(file),
    );
    if (found) return found.file;
  }
  return null;
}
