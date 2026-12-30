// Whether a subagent has read what was closed to it: another job's or try's folder, a run's state, the exams
// beside the snapshots, or a result that this run has put into the Workspace meanwhile.
// It is read off the subagent's own Trace. Such work does not count and is done over.
import fs from "node:fs";
import path from "node:path";
import { readText } from "./files.mjs";
import { argumentsOf, readSession, toolCalls } from "./trace.mjs";
import { visits } from "./visits.mjs";

/** Those who are to know no result of the task: who does it himself, and who says what a right one is. */
const UNAWARE = new Set([
  "work",
  "trials",
  "solve",
  "key",
  "agree",
  "case",
  "inputs",
  "decide",
  "read",
]);

/**
 * `jobs` is the folder all jobs lie in, `results()` the files of others he may have come across, each
 * `{ file, at, name, apart }` with the folder it lay in: what this run has handed over, into the
 * user's own Workspace `apart` from the one he works in, and what somebody left in that one. `given()`
 * are the files he may read: a kept program is much like the results that came before it and are made
 * from it.
 */
export function trespassed(run, job, jobs, results, given) {
  if (!job.session) return false;
  const calls = toolCalls(readSession(run.agent_dir, job.session));
  if (UNAWARE.has(job.kind)) {
    const closed = results();
    const own = closed.length > 0 ? given().map(readText).join("\n") : "";
    if (closed.some((result) => hasRead(calls, result, own))) return true;
  }
  // One that was mistyped is no job's folder, and nothing can be read there.
  const closed = (id, at = path.join(jobs, id)) =>
    /\W/.test(id) || (id !== job.id && fs.existsSync(at));
  // Beside the conversation's own folder lie those of the people who do a task.
  const chats = path.resolve(jobs, "../../..");
  return calls.some((call) => {
    const text = reachOf(call).replace(/\\+/g, "/");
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

/** A file that is read, never run. */
const NOTES = /\.(md|markdown|txt)$/i;
/**
 * What a call can have opened. Whoever writes into his notes what he must not open has opened
 * nothing; a program he writes may do so as soon as it runs.
 */
function reachOf({ args }) {
  const given = argumentsOf(args);
  if (NOTES.test(given.file_path)) return JSON.stringify(given.file_path);
  // The harness takes a command under either name, and models use both.
  const named = ["cmd", "command"].filter((key) => typeof given[key] === "string");
  if (named.length === 0) return args;
  return JSON.stringify({
    ...given,
    ...Object.fromEntries(named.map((key) => [key, withoutNotes(given[key])])),
  });
}
/** A command without the text that it writes into notes, as in `cat > notes.md <<'EOF'`. */
function withoutNotes(command) {
  let end = null;
  const kept = command.split("\n").filter((line) => {
    if (end !== null) {
      if (line.trim() === end) end = null;
      return false;
    }
    const [, target] = />\s*["']?([^\s"';|&<>]+)/.exec(line) ?? [];
    if (NOTES.test(target)) end = /<<-?\s*["']?(\w+)/.exec(line)?.[1] ?? null;
    return true;
  });
  return kept.join("\n");
}

/** Lines this long are nobody else's by chance, and so many of them in one place still less. */
const [LONG, MANY] = [30, 5];
/**
 * Whether a command showed a file, wherever it was read from: enough of its lines came out that he
 * had not written himself by then. Two programs for one kind of task have many lines in common, so
 * those that stand in one of his `own` files tell nothing, unless he went to the place it lies in.
 */
function hasRead(calls, { file, ...place }, own) {
  let lines = [
    ...new Set(
      (readText(file) ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length >= LONG),
    ),
  ];
  const known = new Set(lines.filter((line) => own.includes(line)));
  let went = false;
  return calls.some((call) => {
    const said = Object.values(argumentsOf(call.args)).map(String);
    went ||= visits(said, place);
    const wrote = said.join("\n");
    lines = lines.filter((line) => !wrote.includes(line));
    const shown = lines.filter((line) => String(call.output).includes(line));
    return shown.filter((line) => went || !known.has(line)).length >= MANY;
  });
}
