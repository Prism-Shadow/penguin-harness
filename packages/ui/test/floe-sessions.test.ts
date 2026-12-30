/** Where a Session stands on the board, and what is offered for it. */
import { describe, expect, it } from "vitest";
import {
  actionsOf,
  columnsOf,
  waitingFor,
  type BoardSession,
} from "../src/components/content/floe/sessions/board-model";

const session = (
  id: string,
  state: BoardSession["state"],
  rest: Partial<BoardSession> = {},
): BoardSession => ({ id, state, ...rest });

describe("the board", () => {
  it("puts what needs the reader first, the latest first, and leaves empty columns out", () => {
    const columns = columnsOf([
      session("over", "checked"),
      session("asks", "question", { at: "2026-12-27T10:00:00Z" }),
      session("cut", "cut_off", { at: "2026-12-27T11:00:00Z" }),
      session("quiet", "unreported"),
    ]);
    expect(columns.map(({ column, sessions }) => [column, sessions.map(({ id }) => id)])).toEqual([
      ["yours", ["cut", "asks"]],
      ["check", ["quiet"]],
      ["done", ["over"]],
    ]);
  });

  it("counts as waiting what stands still until the reader acts, and not what is over", () => {
    const states = ["question", "approval", "failed", "cut_off", "working", "done", "checked"];
    expect(waitingFor(states.map((state) => session(state, state as BoardSession["state"])))).toBe(
      4,
    );
  });

  it("offers nothing that needs a run for an archived Session", () => {
    expect(actionsOf(session("a", "failed"))).toContain("resume");
    expect(actionsOf(session("a", "failed", { archived: true }))).toEqual(["check"]);
  });
});
