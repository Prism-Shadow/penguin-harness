/**
 * What the job "What the owner sees" makes of its results. A fault that is known, and only that,
 * leaves the job green: whatever else goes wrong in the same test is new.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OwnerSeesReporter from "../e2e/owner-sees-reporter.mjs";

vi.mock("../e2e/owner-sees.mjs", () => ({
  OWNER_SEES: [
    {
      spec: "fold",
      breaks: "Something jumps",
      known: [
        { title: "nothing jumps", says: ["calendar at 1280"], branch: "kit/calendar" },
        { title: "nothing jumps", says: ["tasks at 900"], branch: "kit/tasks" },
      ],
    },
    { spec: "menus", breaks: "A menu does nothing" },
  ],
}));

const JUMPS = { message: "Error: calendar at 1280, folding\n\nexpect(received).toEqual(expected)" };

type Outcome = "expected" | "unexpected" | "flaky" | "skipped";
const made = (spec: string, title: string, outcome: Outcome, tries: { message: string }[][]) => ({
  title,
  location: { file: `/e2e/${spec}.spec.mjs`, line: 1, column: 1 },
  expectedStatus: "passed",
  outcome: () => outcome,
  results: tries.map((errors) => ({ status: errors.length > 0 ? "failed" : "passed", errors })),
});

let printed = "";
/** Whether the job ends green, and what it says. */
function run(tests: ReturnType<typeof made>[], ended?: string) {
  const reporter = new OwnerSeesReporter();
  reporter.onBegin({}, { allTests: () => tests });
  const red = tests.some((test) => test.outcome() === "unexpected");
  const status = ended ?? (red ? "failed" : "passed");
  const ends = reporter.onEnd({ status }) ?? { status };
  return { green: ends.status === "passed", says: printed };
}

beforeEach(() => {
  printed = "";
  vi.stubEnv("GITHUB_ACTIONS", "");
  vi.stubEnv("GITHUB_STEP_SUMMARY", "");
  vi.spyOn(console, "log").mockImplementation((line: string) => void (printed += `${line}\n`));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

it("ends green with a known fault, and says what it was and who repairs it", () => {
  const { green, says } = run([made("fold", "nothing jumps at all", "unexpected", [[JUMPS]])]);
  expect(green).toBe(true);
  expect(says).toContain("Nothing new is broken; 1 known fault is being repaired");
  expect(says).toContain("being repaired in kit/calendar");
  expect(says).toContain("calendar at 1280, folding");
  expect(says).toContain("Not seen this time: what kit/tasks repairs");
});

it.each([
  ["another place", { message: "Error: usage at 1440, folding" }],
  ["the time limit", { message: "Test timeout of 60000ms exceeded." }],
  ["no server", { message: "Error: page.goto: net::ERR_CONNECTION_REFUSED" }],
])("ends red when the test with the known fault fails through %s as well", (_, other) => {
  for (const tries of [[[JUMPS, other]], [[JUMPS], [other]], [[other]]]) {
    printed = "";
    const { green, says } = run([made("fold", "nothing jumps at all", "unexpected", tries)]);
    expect(green).toBe(false);
    expect(says).toContain("1 thing a person would notice");
    expect(says).toContain(other.message.replace(/^Error: /, ""));
  }
});

it("ends red with a fault in another test, and names a repaired one and one that needed a repeat", () => {
  const { green, says } = run([
    made("fold", "nothing jumps at all", "expected", [[]]),
    made("menus", "opens", "unexpected", [[{ message: "Error: no menu" }]]),
    made("menus", "closes", "flaky", [[{ message: "Error: still there" }], []]),
  ]);
  expect(green).toBe(false);
  expect(says).toContain("Not seen this time: what kit/calendar repairs");
  expect(says).toContain('Passed only when repeated: menus, "closes" (still there)');
});

it("names what was running and what had no turn when the time of the whole run is over", () => {
  // As Playwright hands them over: both are "skipped", and only the one that was running has a result.
  const left = (title: string, results: { status: string; errors: never[] }[]) => ({
    ...made("menus", title, "skipped", []),
    results,
  });
  const tests = [
    made("menus", "opens", "expected", [[]]),
    left("hangs", [{ status: "skipped", errors: [] }]),
    left("waits for its turn", []),
    { ...left("is left out on purpose", []), expectedStatus: "skipped" },
  ];
  const { green, says } = run(tests, "timedout");
  expect(green).toBe(false);
  expect(says).toContain("The run stopped before its end (timedout)");
  expect(says).toContain('### Was running when the time ran out\n\n- menus: "hangs"\n');
  expect(says).toContain('### Had no turn\n\n- menus: "waits for its turn"\n');
  expect(says).not.toContain("on purpose");
  // A known fault beside it does not make such a run green.
  const known = made("fold", "nothing jumps at all", "unexpected", [[JUMPS]]);
  expect(run([known, ...tests], "timedout").green).toBe(false);
  // Nothing of it in a run that came to its end.
  printed = "";
  expect(run(tests, "passed").says).not.toContain("Had no turn");
});
