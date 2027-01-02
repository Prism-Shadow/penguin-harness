/** The report's words. */
import type { Group, TestId } from "./tests";

export const T = {
  title: "Bulk export",
  place: "Pine & Porch store orders",
  rerun: "Run again",
  running: "Running",
  round: (n: number) => `Round ${n}`,
  state: (passed: number, all: number) => `${passed} of ${all} pass`,
  cell: (test: string, n: number, failed: number, runs: number) =>
    `${test}, round ${n}: ${failed === 0 ? `all ${runs} runs pass` : `${failed} of ${runs} runs fail`}`,
  passed: (runs: number) => `All ${runs} runs pass`,
  failed: (failed: number, runs: number) => `${failed} of ${runs} runs fail`,
  first: "First failure",
  want: "Expected",
  got: "Actual",
  fixed: (n: number) => `Changed in round ${n}`,
  undo: "Undo this change and rerun the last round",
  redo: "Restore this change and rerun the last round",
  undone: "Undone in the last round",
  clean: "Every run came out the same.",
  groups: { bulk: "Bulk export", api: "Existing API", stable: "Stability" } satisfies Record<
    Group,
    string
  >,
  tests: {
    match: "Rows match orders",
    comma: "Comma in a name",
    quotes: "Quotes in a name",
    cents: "Totals to the cent",
    empty: "Empty selection",
    chosen: "Only chosen orders",
    single: "Single export",
    fields: "Field order",
    unknown: "Unknown order ID",
    repeat: "Same file twice",
    together: "Two at once",
    large: "300 orders",
  } satisfies Record<TestId, string>,
};
