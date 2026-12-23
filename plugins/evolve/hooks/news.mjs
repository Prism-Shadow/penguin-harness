// What the user is told while a run goes on: the frozen standard, then one line for every change of
// phase, each of them once. The stop hook writes it into the conversation itself. A piece counts
// as told when it stands in the Trace as the assistant's words, so what a stop by the user cut
// off is said the next time, and nothing else is ever said twice.
import { phaseOf, redoText, standardText } from "./report.mjs";
import { saidIn } from "./trace.mjs";

/** How often one text is given before it counts as told all the same, whatever the Trace says. */
const MAX_GIVEN = 2;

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

/** Takes down the last message of a finished run. */
export function noteResult(run, text) {
  run.news ??= [];
  if (!run.news.some((n) => n.id === "result")) add(run, "result", text);
}

/** Marks what the user has got to read by now. */
export function hear(run, records) {
  for (const news of run.news ?? []) {
    if (news.told) continue;
    const since = records.filter((r) => String(r?.timestamp ?? "") >= news.at);
    if (saidIn(since).includes(news.text) || news.given >= MAX_GIVEN) news.told = true;
  }
}

/** What the user has not read yet, in order, as one text to say now; "" when there is nothing new. */
export function tell(run) {
  const open = (run.news ?? []).filter((n) => !n.told);
  for (const news of open) news.given = (news.given ?? 0) + 1;
  return open.map((n) => n.text).join("\n\n");
}
