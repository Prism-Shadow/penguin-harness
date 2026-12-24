// @vitest-environment jsdom
/**
 * A ticket's move and its Undo (ticket-move.ts), against the fetch fake:
 * - Undo is offered at once, draws the ticket back at once, and says nothing when nobody knew.
 * - When an employee had already read of the move, or work began meanwhile, a line says so.
 * - Undone before the move is answered, the board is read once, after both are written.
 * - Of two moves undone in a row, the newer goes first, each named by its own time.
 * - A move the server refuses takes the offer away and fails once, also with Undo pressed meanwhile.
 *
 * And the drawn moves: a board read before the write doesn't put the ticket back.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import type { OrgTicketsResponse } from "@prismshadow/penguin-server/api";
import {
  drawnMoves,
  moveTicket,
} from "@prismshadow/penguin-library-organization/web/company/ticket-move";
import { apiError, json, stubFetch } from "@prismshadow/penguin-web/test-helpers/fetch";
import { click, mount, run, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const BASE = "/api/projects/p/organizations/acme/tickets/t1";
const ticket = {
  ticketId: "t1",
  title: "Write docs",
  status: "proposed" as const,
  running: false,
};

let undone: { running: boolean; told: string[] };
let refuses: boolean;
/** What the answer waits for. */
let hold: Promise<void> | undefined;
let sent: string[];
/** The columns the ticket was drawn in, and when the board was read again. */
let drawn: string[];

beforeEach(async () => {
  undone = { running: false, told: [] };
  refuses = false;
  hold = undefined;
  sent = [];
  drawn = [];
  stubFetch(async ({ path, body }) => {
    const act = path.slice(BASE.length + 1);
    const { status, movedAt } = body as { status: string; movedAt?: string };
    sent.push([act, status, ...(movedAt === undefined ? [] : [movedAt])].join(" "));
    const at = `at-${sent.length}`;
    await hold;
    if (refuses) return apiError(500, "internal");
    return json(
      act === "move"
        ? { ...ticket, history: [{ at, by: "user:carol", action: "moved", note: status }] }
        : { ticket: { ...ticket, running: undone.running }, told: undone.told },
    );
  });
  await mount(h(Toaster));
});
afterEach(unmountAll);

const said = () => document.body.textContent;
const undo = () =>
  [...document.querySelectorAll("button")].find((b) => b.textContent.startsWith(S.common.undo));
const move = () =>
  moveTicket({
    projectId: "p",
    orgId: "acme",
    ticket,
    to: "done",
    nameOf: (id) => (id === "acme_hr" ? "Mina" : id),
    draw: (status) => drawn.push(status),
    changed: () => drawn.push("read"),
  });

describe("moving a ticket", () => {
  it("is undone without a word when nobody knew of it", async () => {
    await run(move);
    expect(said()).toContain(
      S.company.tickets.movedTo("Write docs", S.company.tickets.columns.done!),
    );
    await click(undo()!);
    await settle();
    expect(sent).toEqual(["move done", "undo-move proposed at-1"]);
    expect(drawn).toEqual(["done", "read", "proposed", "read"]);
    expect(undo()).toBeUndefined();
    expect(said()).not.toContain(S.company.tickets.undoneTold(["Mina"]));
  });

  it("says who had already read of it", async () => {
    undone.told = ["acme_hr"];
    await run(move);
    await click(undo()!);
    await settle();
    expect(said()).toContain(S.company.tickets.undoneTold(["Mina"]));
  });

  it("says that work has begun, before who knew", async () => {
    undone = { running: true, told: ["acme_hr"] };
    await run(move);
    await click(undo()!);
    await settle();
    expect(said()).toContain(S.company.tickets.undoneRunning("Write docs"));
  });

  it("is undone before the server has answered it", async () => {
    let answer = () => {};
    hold = new Promise<void>((resolve) => (answer = resolve));
    await run(() => void move());
    await click(undo()!);
    expect(drawn).toEqual(["done", "proposed"]);
    answer();
    await settle();
    expect(sent).toEqual(["move done", "undo-move proposed at-1"]);
    expect(drawn).toEqual(["done", "proposed", "read"]);
  });

  it("is undone after a newer one of the same ticket", async () => {
    await run(move);
    await run(move);
    await run(() => {
      undo()!.click();
      undo()!.click();
    });
    await settle();
    expect(sent).toEqual([
      "move done",
      "move done",
      "undo-move proposed at-2",
      "undo-move proposed at-1",
    ]);
  });

  it("says a refusal once, with Undo pressed before it came", async () => {
    refuses = true;
    let answer = () => {};
    hold = new Promise<void>((resolve) => (answer = resolve));
    let failed: unknown;
    await run(() => void move().catch((e: unknown) => (failed = e)));
    await click(undo()!);
    answer();
    await settle();
    expect(failed).toMatchObject({ status: 500 });
    expect(sent).toEqual(["move done"]);
    // The page that asked for the move says it; Undo adds nothing.
    expect(document.querySelectorAll("[data-slot=toast]")).toHaveLength(0);
  });

  it("offers nothing when the server refused it", async () => {
    refuses = true;
    await run(() => expect(move()).rejects.toMatchObject({ status: 500 }));
    await settle();
    expect(undo()).toBeUndefined();
  });
});

describe("the drawn moves", () => {
  const board = (status: string) =>
    ({
      columns: {
        proposed: [],
        in_progress: [],
        review: [],
        done: [],
        rejected: [],
        [status]: [ticket],
      },
    }) as unknown as OrgTicketsResponse;
  const where = (b: OrgTicketsResponse | null) =>
    b === null ? null : Object.entries(b.columns).find(([, held]) => held.length > 0)![0];

  it("outlast a board read before the write, and end with one read after it", () => {
    const moves = drawnMoves();
    const early = moves.read();
    const written = moves.draw("t1", "done", "2026-12-25T00:00:00Z");
    expect(where(early(board("proposed")))).toBe("done");
    written();
    expect(where(moves.read()(board("review")))).toBe("review");
  });

  it("keep an undone ticket in its old column while the move's own reading arrives", () => {
    const moves = drawnMoves();
    moves.draw("t1", "done", "2026-12-25T00:00:00Z")();
    const afterMove = moves.read();
    const undone = moves.draw("t1", "proposed", "2026-12-25T00:00:05Z");
    expect(where(afterMove(board("done")))).toBe("proposed");
    undone();
    expect(where(moves.read()(board("proposed")))).toBe("proposed");
  });

  it("a reading that a later one overtook is not shown", () => {
    const moves = drawnMoves();
    const first = moves.read();
    expect(where(moves.read()(board("done")))).toBe("done");
    expect(first(board("proposed"))).toBeNull();
  });
});
