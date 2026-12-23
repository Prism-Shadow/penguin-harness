// What the user is told while a run goes on: the frozen standard, then one line for every change of
// phase, each of them once. A piece of news counts as told when it stands in a message of the main
// Agent, read off the Trace, and not when a command has printed it: a model may call a command
// twice, or do something else with what it reads. Until it is told every command prints it again,
// and the stop hook asks for it, though not without end; what is left stands before the result.
import { phaseOf, redoText, standardText } from "./report.mjs";
import { saidIn } from "./trace.mjs";

/** How often the stop hook asks for the same piece of news before it lets go. */
const MAX_ASKED = 2;

/** Only the words count: a model may set a table or a mark a little differently. */
const words = (text) =>
  text
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}]+/gu, "")
    .toLowerCase();

const add = (run, id, text) => run.news.push({ id, text, at: new Date().toISOString() });

/** Takes down what is new since the last time: a phase, or a part that is done again. */
export function note(run) {
  if (!run.news) {
    run.news = [];
    add(run, "standard", standardText(run));
  }
  for (const [i, job] of run.jobs.entries()) {
    const again = run.jobs.slice(i + 1).some((j) => j.step === job.step);
    if (job.state === "void" && again && !run.news.some((n) => n.id === job.id))
      add(run, job.id, redoText(run));
  }
  const { id, text } = phaseOf(run);
  if (!run.news.some((n) => n.id === id)) add(run, id, text);
}

/** Marks what the user has got to read by now. */
export function hear(run, records) {
  for (const news of run.news ?? []) {
    if (news.told) continue;
    const since = records.filter((r) => String(r?.timestamp ?? "") >= news.at);
    if (words(saidIn(since)).includes(words(news.text))) news.told = true;
  }
}

const open = (run) => (run.news ?? []).filter((n) => !n.told);
const joined = (news) => news.map((n) => n.text).join("\n\n");

/** What the user has not read yet, in order, as one text; "" when there is nothing new. */
export const untold = (run) => joined(open(run));

/** What the stop hook asks for: all of it, unless it has asked for every piece often enough. */
export function overdue(run) {
  const due = open(run);
  if (due.every((n) => (n.asked ?? 0) >= MAX_ASKED)) return "";
  for (const news of due) news.asked = (news.asked ?? 0) + 1;
  return joined(due);
}
