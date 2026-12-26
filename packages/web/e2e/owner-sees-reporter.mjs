/**
 * Says in plain words what broke: in the log, in the summary of the GitHub run and as a note on
 * the line that failed. What each spec means stands in owner-sees.mjs. A run that is red only
 * through faults that list names as known ends green, with their names. Known is what an entry says
 * goes wrong: anything else that goes wrong in the same test is new.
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

/** An error's first line, and what was expected and found where the test says it. */
function said(error) {
  const lines = plainLines(error);
  const facts = lines.slice(1).filter((line) => /^(Expected|Received)\b/.test(line));
  return [(lines[0] ?? "").replace(/^Error: /, ""), ...facts.slice(0, 2)].join("; ");
}

/** What went wrong in a test, over all its tries, each thing once. */
function reasons(test) {
  const all = test.results.flatMap(({ errors, status }) =>
    errors.length > 0 ? errors.map(said) : status === "passed" ? [] : [status],
  );
  return all.length > 0 ? [...new Set(all)] : ["did not run"];
}

/**
 * What a run that was ended before its end leaves open. Playwright calls both kinds skipped: the test
 * that was running, which has a result, and one that had no turn, which has none.
 */
function unfinished(tests) {
  const open = tests.filter(
    ({ expectedStatus, results }) =>
      expectedStatus !== "skipped" &&
      ["skipped", "interrupted", undefined].includes(results.at(-1)?.status),
  );
  return [
    ["Was running when the time ran out", open.filter(({ results }) => results.length > 0)],
    ["Had no turn", open.filter(({ results }) => results.length === 0)],
  ].filter(([, some]) => some.length > 0);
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
      const faultsOf = (test) => faults.filter(({ title }) => test.title.startsWith(title));
      const isOf = (reason) => (fault) => fault.says.some((words) => reason.startsWith(words));
      const isKnown = (test) => (reason) => faultsOf(test).some(isOf(reason));
      const red = tests.filter((test) => test.outcome() === "unexpected");
      const fresh = red.filter((test) => !reasons(test).every(isKnown(test)));
      unknown += fresh.length;
      known += red.length - fresh.length;
      if (fresh.length > 0) {
        lines.push("", `### ${breaks}`, "");
        for (const test of fresh) {
          const found = reasons(test).filter((reason) => !isKnown(test)(reason));
          lines.push(`- ${spec}: "${test.title}"`, ...found.map((reason) => `  - ${reason}`));
          if (process.env.GITHUB_ACTIONS) {
            const errors = test.results.flatMap((each) => each.errors);
            const error = errors.find((each) => found.includes(said(each)));
            const at = error?.location ?? test.location;
            const file = relative(process.env.GITHUB_WORKSPACE ?? process.cwd(), at.file);
            console.log(
              `::error file=${file},line=${at.line},title=${escaped(breaks).replace(/[:,]/g, " ")}::${escaped(`${test.title}: ${found[0]}`)}`,
            );
          }
        }
      }
      for (const test of tests)
        for (const fault of faultsOf(test)) {
          const { branch } = fault;
          const seen = reasons(test).filter((reason) => isOf(reason)(fault));
          if (seen.length > 0)
            lines.push(
              "",
              `Known, being repaired in ${branch}: ${breaks} (${spec}: "${test.title}")`,
              "",
              ...seen.map((reason) => `- ${reason}`),
            );
          else
            lines.push(
              "",
              `Not seen this time: what ${branch} repairs in ${spec}, "${test.title}" (${fault.says.join("; ")}). If it is repaired, its line in owner-sees.mjs can go.`,
            );
        }
      for (const test of tests.filter((test) => test.outcome() === "flaky"))
        lines.push("", `Passed only when repeated: ${spec}, "${test.title}" (${reasons(test)[0]})`);
    }
    for (const error of this.errors) lines.push("", `Outside every test: ${error}`);
    if (["timedout", "interrupted"].includes(result.status))
      for (const [what, some] of unfinished(all))
        lines.push(
          "",
          `### ${what}`,
          "",
          ...some.map((test) => `- ${specOf(test)}: "${test.title}"`),
        );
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
