/**
 * Names every test that passed only when it was repeated, in the log and in the summary of the
 * GitHub run. Playwright counts such a test as passed; here it stays in sight.
 */
import { appendFileSync } from "node:fs";

export default class RepeatedReporter {
  onBegin(_config, suite) {
    this.suite = suite;
  }

  onEnd() {
    const names = this.suite
      .allTests()
      .filter((test) => test.outcome() === "flaky")
      .map((test) => test.titlePath().filter(Boolean).join(" › "));
    if (names.length === 0) return;
    const lines = [
      `### ${names.length} passed only when repeated`,
      "",
      ...names.map((name) => `- ${name}`),
      "",
    ];
    console.log(`\n${lines.join("\n")}`);
    if (process.env.GITHUB_STEP_SUMMARY)
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lines.join("\n")}\n`);
  }

  printsToStdio() {
    return false;
  }
}
