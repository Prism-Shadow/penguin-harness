/**
 * Says in plain words what broke: in the log, in the summary of the GitHub run and as a note on
 * the line that failed. What each spec means stands in owner-sees.mjs. A run that is red only
 * through faults that list names as known ends green, with their names.
 */
import { appendFileSync } from "node:fs";
import { basename, relative } from "node:path";
import { OWNER_SEES } from "./owner-sees.mjs";

const COLOURS = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

const plainLines = (error) =>
  (error.message ?? error.value ?? "")
    .replace(COLOURS, "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** The first line of what went wrong, and what was expected and found where the test says it. */
function reason(test) {
  const result = test.results.findLast((each) => each.errors.length > 0) ?? test.results.at(-1);
  const error = result?.errors[0];
  if (error === undefined) return result?.status ?? "did not run";
  const lines = plainLines(error);
  const facts = lines.slice(1).filter((line) => /^(Expected|Received)\b/.test(line));
  return [(lines[0] ?? "").replace(/^Error: /, ""), ...facts.slice(0, 2)].join("; ");
}

/** One line for a GitHub command: it ends at a line's end, and reads `%` itself. */
const escaped = (text) => text.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");

export default class OwnerSeesReporter {
  onBegin(_config, suite) {
    this.suite = suite;
    this.errors = [];
  }

  /** What went wrong outside every test: a spec that can't be read, a worker that died. */
  onError(error) {
    this.errors.push(plainLines(error)[0] ?? "no reason given");
  }

  onEnd(result) {
    const lines = [];
    let unknown = 0;
    let known = 0;
    const specOf = (test) => basename(test.location.file).replace(/\.spec\.mjs$/, "");
    const all = this.suite.allTests();
    const others = new Set(all.map(specOf));
    for (const { spec } of OWNER_SEES) others.delete(spec);
    // One that was run by hand beside the list has no fault that is known.
    const unnamed = [...others].map((spec) => ({ spec, breaks: `Something ${spec} watches` }));
    for (const { spec, breaks, known: faults = [] } of [...OWNER_SEES, ...unnamed]) {
      const tests = all.filter((test) => specOf(test) === spec);
      const faultOf = (test) => faults.find(({ title }) => test.title.startsWith(title));
      const red = tests.filter((test) => test.outcome() === "unexpected");
      const fresh = red.filter((test) => faultOf(test) === undefined);
      unknown += fresh.length;
      known += red.length - fresh.length;
      if (fresh.length > 0) {
        lines.push("", `### ${breaks}`, "");
        for (const test of fresh) {
          lines.push(`- ${spec}: "${test.title}"`, `  - ${reason(test)}`);
          if (process.env.GITHUB_ACTIONS) {
            const at = test.results.at(-1)?.errors[0]?.location ?? test.location;
            const file = relative(process.env.GITHUB_WORKSPACE ?? process.cwd(), at.file);
            console.log(
              `::error file=${file},line=${at.line},title=${escaped(breaks).replace(/[:,]/g, " ")}::${escaped(`${test.title}: ${reason(test)}`)}`,
            );
          }
        }
      }
      for (const test of red.filter(faultOf))
        lines.push(
          "",
          `Known, being repaired in ${faultOf(test).branch}: ${breaks} (${spec}: "${test.title}")`,
        );
      for (const test of tests.filter((test) => test.outcome() === "expected" && faultOf(test)))
        lines.push(
          "",
          `Repaired: ${spec}, "${test.title}". Its line in owner-sees.mjs under "known" can go.`,
        );
      for (const test of tests.filter((test) => test.outcome() === "flaky"))
        lines.push("", `Passed only when repeated: ${spec}, "${test.title}" (${reason(test)})`);
    }
    for (const error of this.errors) lines.push("", `Outside every test: ${error}`);
    const stopped = result.status !== "passed" && unknown + known === 0;
    const head = stopped
      ? `## The run stopped before its end (${result.status}): nothing is known about the page`
      : unknown > 0
        ? `## ${unknown} ${unknown === 1 ? "thing" : "things"} a person would notice`
        : this.errors.length > 0
          ? "## Something went wrong outside the tests"
          : known > 0
            ? `## Nothing new is broken; ${known} known ${known === 1 ? "fault is" : "faults are"} being repaired`
            : "## Nothing broken that these specs watch";
    const text = [head, ...lines, ""].join("\n");
    console.log(`\n${text}`);
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
    const onlyKnown = unknown === 0 && known > 0 && this.errors.length === 0;
    if (result.status === "failed" && onlyKnown) return { status: "passed" };
    return undefined;
  }

  printsToStdio() {
    return false;
  }
}
