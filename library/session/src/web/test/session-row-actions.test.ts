/**
 * The session list's row extensions (features/session-list/row-actions.ts).
 *
 * - Contributions are split by what they add, each kind in `order`.
 * - A row's marks: each kind says the first non-null label of its contributions, and the list says
 *   them with the same function until a contribution has new words.
 */
import type { Contributed } from "@prismshadow/penguin-core/kernel";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { RowAction } from "@prismshadow/penguin-web/internal";
import { describe, expect, it } from "vitest";
import {
  composeMarks,
  rowExtensionsOf,
} from "@prismshadow/penguin-library-session/web/session-list/row-actions";

const contributed = (id: string, order: number, code: RowAction): Contributed =>
  ({ id, from: "Test", data: { order }, code }) as unknown as Contributed;

const Dialog = () => null;
const entry = (id: string) => ({ id, label: () => id, icon: "", Dialog });
const session = (sessionId: string) => ({ sessionId }) as SessionInfo;

describe("rowExtensionsOf", () => {
  it("splits the contributions by what they add, in order", () => {
    const browse = { id: "browse", label: () => "", icon: "", run: () => undefined };
    const relay = { kind: "relay" as const, useLabel: () => () => null };
    const rows = rowExtensionsOf([
      contributed("late", 20, { sessionEntry: entry("late") }),
      contributed("both", 10, { sessionEntry: entry("early"), sessionMark: relay }),
      contributed("dock", 10, { workspaceEntry: browse }),
    ]);
    expect(rows.sessionEntries.map((e) => e.id)).toEqual(["early", "late"]);
    expect(rows.marks).toEqual([relay]);
    expect(rows.workspaceEntries).toEqual([browse]);
  });
});

describe("composeMarks", () => {
  it("each kind says the first non-null label of its contributions", () => {
    const marksOf = composeMarks([
      { kind: "scheduled", useLabel: () => (s) => (s.sessionId === "a" ? "alarm" : null) },
      { kind: "relay", useLabel: () => () => null },
      { kind: "relay", useLabel: () => (s) => `via ${s.sessionId}` },
    ])();
    expect(marksOf(session("a"))).toEqual({ scheduled: "alarm", relay: "via a" });
    expect(marksOf(session("b"))).toEqual({ relay: "via b" });
  });

  it("is the same function from one drawing of the list to the next, until the words change", () => {
    let relay = () => "via one" as string | null;
    const useRowMarks = composeMarks([{ kind: "relay", useLabel: () => relay }]);
    const before = useRowMarks();
    expect(useRowMarks()).toBe(before);
    relay = () => "via two";
    expect(useRowMarks()).not.toBe(before);
    expect(useRowMarks()(session("a"))).toEqual({ relay: "via two" });
  });
});
