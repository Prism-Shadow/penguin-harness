// Whether a subagent has read what was closed to it: another job's or try's folder, a run's state, the exams
// beside the snapshots, or a result that this run has put into the Workspace meanwhile.
// It is read off the subagent's own Trace. Such work does not count and is done over.
import fs from "node:fs";
import path from "node:path";
import { readText } from "./files.mjs";
import { argumentsOf, readSession, toolCalls } from "./trace.mjs";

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
  "moments",
]);

/** `jobs` is the folder all jobs lie in, `results()` the files of others he may
 * have come across: what this run has handed over, and what somebody left in the Workspace. */
export function trespassed(run, job, jobs, results) {
  if (!job.session) return false;
  const calls = toolCalls(readSession(run.agent_dir, job.session));
  if (UNAWARE.has(job.kind) && results().some((file) => hasRead(calls, file))) return true;
  // One that was mistyped is no job's folder, and nothing can be read there.
  const closed = (id, at = path.join(jobs, id)) =>
    /\W/.test(id) || (id !== job.id && fs.existsSync(at));
  // Beside the conversation's own folder lie those of the people who do a task.
  const chats = path.resolve(jobs, "../../..");
  // A reader has only the result in hand; the material would tell him what is right.
  if (job.kind === "use" && calls.some((call) => inWorkspace(call, run))) return true;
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

/** A text with every path in it spelled one way: on Windows both slashes and either case will do. */
const spelled = (text) => {
  const slashed = text.replace(/\\+/g, "/");
  return process.platform === "win32" ? slashed.toLowerCase() : slashed;
};
/** A command that goes to a folder named by its whole path, `C:/` included. */
const GOES_ELSEWHERE = /\b(cd|pushd)\s+(\/d\s+)?["']?([/~$\\]|[a-z]:[\\/])/i;
/** Commands that read all there is below a folder. */
const DEEP = /\brg\b|\b(grep|tar|cp)\b.*\s-\w*[rR]|\b(find|ls)\b.*(-exec|xargs)/;
/**
 * Whether a call reaches into the user's Workspace or the copy of it: by its whole path, or by a name in it, since a
 * command starts there unless it says otherwise.
 */
function inWorkspace(call, run) {
  // He is started in the copy where there is one, so a bare name is one of its names.
  const workspace = run.copy ?? run.workspace;
  const reach = spelled(reachOf(call));
  if ([workspace, run.workspace].some((dir) => reach.includes(spelled(dir)))) return true;
  const { file_path, workdir, cmd, command = cmd } = argumentsOf(call.args);
  const at = (name) => fs.statSync(path.join(workspace, name), { throwIfNoEntry: false });
  const relative = (name) => name !== "" && !path.isAbsolute(name) && !/^[-~$]/.test(name);
  if (typeof file_path === "string") return relative(file_path) && Boolean(at(file_path));
  if (typeof command !== "string") return false;
  // Where he has gone to another folder first, a bare name is one of that folder's.
  if (path.isAbsolute(String(workdir ?? "")) || GOES_ELSEWHERE.test(command)) return false;
  const deep = DEEP.test(command);
  return withoutNotes(command)
    .split(/[\s"'`;|&<>()=,]+/)
    .filter(relative)
    .some((name) => (deep && at(name)?.isDirectory()) || at(name)?.isFile());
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
 * had not written himself by then. Two programs for one kind of task have such lines in common.
 */
function hasRead(calls, file) {
  let lines = [
    ...new Set(
      (readText(file) ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line.length >= LONG),
    ),
  ];
  return calls.some(({ args, output }) => {
    const wrote = Object.values(argumentsOf(args)).join("\n");
    lines = lines.filter((line) => !wrote.includes(line));
    return lines.filter((line) => String(output).includes(line)).length >= MANY;
  });
}
