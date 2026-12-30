// @vitest-environment jsdom
/**
 * Evolution cards in a conversation, with the shipped Floe plugin drawing its replies.
 *
 * - Given a run's card in the mode's message of the same turn, or in what its own command printed,
 *   the reply shows it; given a card nothing but the reply has, only the text around it shows, drawn
 *   or as text.
 * - Given a card still being written, a reported one holds its place without a figure and another
 *   shows nothing.
 * - Given a page that begins after older turns, a card shows or stays away as it does when the
 *   older turns are loaded.
 * - Given the command's output came folded, the place is held, the whole output is asked for once,
 *   and the card stands there when it has come.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { MemoryRouter } from "react-router";
import type { ChatItem, ToolCallItem } from "@prismshadow/penguin-web/internal";
import {
  LocaleProvider,
  setRunningServerModules,
  setServerModuleGates,
  ThemeProvider,
} from "@prismshadow/penguin-web/internal";
import { MessageItems } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { setReplyBlocks } from "@prismshadow/penguin-library-session/web/chat/reply-blocks";
import { floeReplyBlocks } from "../../../plugins/floe/src/web/reply-blocks";
import { mount, unmountAll } from "./helpers/dom";

const CARD = `<Evolution
  phase="done"
  outcome="improved"
  agent={{"from":4,"to":5}}
  versions={["First version","Second version"]}
  scores={[{"name":"Total","values":[61,83],"max":100,"total":true}]}
/>`;
const REPLY = `Better now.\n\n${CARD}\n\nThe files are in place.`;

let nextId = 1;
const said = (text: string, sender?: "harness"): ChatItem => ({
  kind: "user_text",
  id: nextId++,
  text,
  ...(sender ? { sender } : {}),
});
const reply = (text = REPLY, streaming = false): ChatItem => ({
  kind: "assistant_text",
  id: nextId++,
  text,
  streaming,
});
const news = () => said(`Self-evolution: there is news.\n\n${CARD}`, "harness");
const take = (output: string): ToolCallItem => ({
  kind: "tool_call",
  id: nextId++,
  toolCallId: `call-${nextId}`,
  name: "exec_command",
  argumentsText: JSON.stringify({ cmd: "/x/scratchpad/s1/evolve/evolve take" }),
  callStreaming: false,
  callComplete: true,
  output,
  outputStreaming: false,
  outputComplete: true,
});

const drawing = (on: boolean) => setRunningServerModules(on ? ["FloeModule"] : []);
const page = () => document.body;
const card = () => page().querySelector('[data-floe="Evolution"]');

async function show(items: ChatItem[], ctx: Partial<StreamRenderContext> = {}) {
  const transcript = createElement(MessageItems, {
    items,
    ctx: {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
      a2uiActions: { interactive: true, fill: () => {}, lang: "en" },
      ...ctx,
    },
  });
  const app = createElement(
    LocaleProvider,
    null,
    createElement(ThemeProvider, null, createElement(MemoryRouter, null, transcript)),
  );
  await mount(app);
}

beforeEach(() => {
  // jsdom answers no media query; the page's theme asks whether the system is dark.
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  setServerModuleGates(new Map([["FloeWebModule", ["FloeModule"]]]));
  setReplyBlocks([{ blocks: floeReplyBlocks, from: "FloeWebModule" }]);
  drawing(true);
});
afterEach(async () => {
  await unmountAll();
  setReplyBlocks([]);
  setServerModuleGates(new Map());
  setRunningServerModules(null);
  vi.unstubAllGlobals();
});

describe("an evolution card in a conversation", () => {
  it("is drawn when the run reported it, in a message or through its command", async () => {
    for (const items of [
      [said("Write it"), news(), reply()],
      [said("Write it"), said("Self-evolution: run take.", "harness"), take(CARD), reply()],
    ]) {
      await show(items);
      expect(card()?.textContent).toContain("83");
      await unmountAll();
    }
  });

  it("leaves only the text around it when nobody but the Agent has it", async () => {
    await show([said("Write it"), reply()]);
    expect(card()).toBeNull();
    expect(page().textContent).toContain("Better now.");
    expect(page().textContent).toContain("The files are in place.");
    expect(page().textContent).not.toMatch(/61|83|scored|Evolution/);
  });

  it("follows the same rule where no plugin draws it", async () => {
    drawing(false);
    await show([said("Write it"), news(), reply()]);
    expect(page().textContent).toContain("61 → 83 / 100");
    await unmountAll();
    await show([said("Write it"), reply()]);
    expect(page().textContent).not.toMatch(/61|83|scored/);
  });

  it("never shows a figure of an invented one while it is written", async () => {
    for (let end = 14; end <= REPLY.length; end += 9) {
      await show([said("Write it"), reply(REPLY.slice(0, end), true)]);
      expect(card(), REPLY.slice(0, end)).toBeNull();
      expect(page().textContent).not.toMatch(/61|83|Evolution/);
      await unmountAll();
    }
  });

  it("holds the place of a reported one while it is written, and shows it when it is whole", async () => {
    const whole = REPLY.indexOf("/>") + 2;
    for (const end of [REPLY.indexOf("agent="), whole - 20, whole - 1]) {
      await show([said("Write it"), news(), reply(REPLY.slice(0, end), true)]);
      expect(card()).not.toBeNull();
      expect(card()!.textContent).not.toMatch(/61|83/);
      await unmountAll();
    }
    await show([said("Write it"), news(), reply(REPLY.slice(0, whole + 1), true)]);
    expect(card()!.textContent).toContain("83");
  });

  it("does not depend on how much of the conversation is loaded", async () => {
    const older = [said("Write it"), news(), reply()];
    const repeated = [said("Once more"), reply()];
    const own = [news(), reply()];
    for (const [tail, cards] of [
      [repeated, 0],
      [own, 1],
    ] as const) {
      for (const before of [[], older]) {
        await show([...before, ...tail]);
        const drawn = page().querySelectorAll('[data-floe="Evolution"]').length;
        expect(drawn - (before.length > 0 ? 1 : 0)).toBe(cards);
        await unmountAll();
      }
    }
  });
});

describe("a card in a command's output that came folded", () => {
  it("has its place held while the whole output is fetched, and none when that fails", async () => {
    const folded = take("It went well");
    folded.elidedOutput = { record: { type: "model_msg" } as never, entries: [] };
    const load = vi.fn();
    const items = [said("Self-evolution: run take.", "harness"), folded, reply()];
    await show(items, { bodies: { load } });
    expect(load).toHaveBeenCalledTimes(1);
    expect(card()?.textContent).not.toMatch(/61|83/);
    await unmountAll();

    folded.output = CARD;
    delete folded.elidedOutput;
    await show(items, { bodies: { load } });
    expect(card()?.textContent).toContain("83");
    await unmountAll();

    folded.output = "It went well";
    folded.elidedOutput = { record: { type: "model_msg" } as never, entries: [] };
    folded.bodyLoad = { doneBytes: 0, totalBytes: 9, error: "gone" };
    await show(items, { bodies: { load } });
    expect(card()).toBeNull();
    expect(load).toHaveBeenCalledTimes(1);
  });
});
