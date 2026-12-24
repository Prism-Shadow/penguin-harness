/**
 * What a call's bar says (trace-words.ts): the failure's colour is for a run that failed. One that
 * a person or a rule refused, or that was stopped, did not fail, and says which it was in words.
 */
import { describe, expect, it } from "vitest";
import { S } from "@prismshadow/penguin-web/internal";
import { runFailed, runWord } from "@prismshadow/penguin-library-trace/web/traces/trace-words";

describe("a run's bar", () => {
  it("is a failure only where the run failed, and says how it ended", () => {
    const cases: [string | undefined, string | undefined, boolean, string][] = [
      ["completed", "allow", false, ""],
      [undefined, "allow", false, ""],
      ["timeout", "allow", true, `${S.chat.workStepsFailed} · timeout`],
      ["aborted", "allow", false, S.chat.workStopped],
      ["aborted", "deny", false, S.chat.denied],
      ["aborted", "forbidden", false, S.chat.deniedByRule],
    ];
    for (const [status, decision, failed, word] of cases) {
      expect(runFailed(status, decision)).toBe(failed);
      expect(runWord(status, decision)).toBe(word);
    }
  });
});
