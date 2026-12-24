// @vitest-environment jsdom
/**
 * A ticket's move and its Undo (ticket-move.ts), against the fetch fake:
 * - Undo is offered at once, draws the ticket back at once, and says nothing when nobody knew.
 * - When an employee had already read of the move, or work began meanwhile, a line says so.
 * - A move the server refuses takes the offer away and fails.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Toaster } from "@prismshadow/penguin-kit";
import { S } from "@prismshadow/penguin-web/internal";
import { moveTicket } from "@prismshadow/penguin-library-organization/web/company/ticket-move";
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
let sent: string[];
/** The columns the ticket was drawn in, and when the board was read again. */
let drawn: string[];

beforeEach(async () => {
  undone = { running: false, told: [] };
  refuses = false;
  sent = [];
  drawn = [];
  stubFetch(({ path, body }) => {
    const act = path.slice(BASE.length + 1);
    sent.push(`${act} ${(body as { status: string }).status}`);
    if (refuses) return apiError(500, "internal");
    return json(
      act === "move" ? {} : { ticket: { ...ticket, running: undone.running }, told: undone.told },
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
    expect(sent).toEqual(["move done", "undo-move proposed"]);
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

  it("offers nothing when the server refused it", async () => {
    refuses = true;
    await run(() => expect(move()).rejects.toMatchObject({ status: 500 }));
    await settle();
    expect(undo()).toBeUndefined();
  });
});
