/**
 * What a conversation prints cannot give the terminal orders (src/terminal-text.ts).
 *
 * - Given text with escapes and other controls, then they are gone and the letters stay; colours,
 *   tabs, line feeds and carriage returns stay as well.
 * - Given an order that comes in two writes, then neither half acts.
 * - Given a reply, a thought or a tool's output that would hide what follows it, streamed or from
 *   history, then the call a person is asked to approve is printed on a terminal put back to plain
 *   letters, without colour too.
 */
import { describe, expect, it } from "vitest";
import { Writable } from "node:stream";
import {
  assistantText,
  partialText,
  partialThinking,
  partialToolCallOutput,
  toolCall,
} from "@prismshadow/penguin-core";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { renderHistory, StreamRenderer } from "../src/render.js";
import { inertText } from "../src/terminal-text.js";

const t = getMessages("en");

/** What stops lines from wrapping, conceals, draws lines for letters, confines scrolling, moves up. */
const ORDERS = ["\x1b[?7l", "\x1b(0", "\x0e", "\x1b[1;3r", "\x1b[2A", "\x9b?7l", "\x1bc", "\x1b[8"];

function terminal() {
  let printed = "";
  const stream = Object.assign(
    new Writable({
      write(chunk, _encoding, done) {
        printed += String(chunk);
        done();
      },
    }),
    { isTTY: true, columns: 80, rows: 24 },
  );
  return { stream, printed: () => printed };
}

/** Every escape of `text` that is no colour, and every control but the four that stay. */
const orders = (text: string) =>
  text.replace(/\x1b\[[\d;:]*m/g, "").match(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g) ?? [];

describe("inertText", () => {
  it.each([
    ["a\x1b[?7lb", "ab"],
    ["a\x1b[2J\x1b[3;4Hb", "ab"],
    ["a\x1b(0b\x0ec\x1bcd", "abcd"],
    ["\x1b]0;title\x07a\x1b]8;;https://a.b\x1b\\link\x1b]8;;\x1b\\", "alink"],
    ["\x1bP+q\x1b\\a", "a"],
    ["a\x08\x07\x00\x7fb\u009b?7l", "ab?7l"],
    // Cut off: what is left of them is letters.
    ["a\x1b", "a"],
    ["a\x1b[?7", "a?7"],
    ["a\x1b]0;no end\nb", "a0;no end\nb"],
    ["\x1b\x1b[?7la", "a"],
  ])("takes the orders out of %j", (text, left) => {
    expect(inertText(text)).toBe(left);
  });

  it("leaves colours, tabs and line ends alone", () => {
    const text = "\x1b[1;38;5;8mbold\x1b[0m\tone\r\ntwo\rthree 数字";
    expect(inertText(text)).toBe(text);
  });
});

describe("a conversation on the terminal", () => {
  it("prints a reply, a thought and a tool's output without their orders, whole or in two pieces", () => {
    const { stream, printed } = terminal();
    const r = new StreamRenderer(stream, t);
    for (const order of ORDERS) {
      const [head, tail] = [order.slice(0, 1), order.slice(1)];
      for (const pieces of [[`a${order}b`], [`a${head}`, `${tail}b`]]) {
        r.handle(partialThinking("start"));
        for (const thinking of pieces) r.handle(partialThinking("delta", thinking));
        r.handle(partialThinking("stop"));
        r.handle(partialText("start", ""));
        for (const text of pieces) r.handle(partialText("delta", text));
        r.handle(partialText("stop", ""));
        r.handle(partialToolCallOutput({ eventType: "start", toolCallId: "c" }));
        for (const output of pieces)
          r.handle(partialToolCallOutput({ eventType: "delta", output, toolCallId: "c" }));
        r.handle(partialToolCallOutput({ eventType: "stop", toolCallId: "c" }));
      }
    }
    renderHistory(
      ORDERS.map((order) => assistantText(`a${order}b`)),
      stream,
      t,
    );
    expect(printed()).toContain("a");
    expect(orders(printed())).toEqual([]);
  });

  it("puts the terminal back to plain letters before the call it asks about", () => {
    const { stream, printed } = terminal();
    const r = new StreamRenderer(stream, t);
    r.handle(partialText("start", ""));
    r.handle(partialText("delta", "Reading first.\x1b[8m"));
    r.handle(partialText("stop", ""));
    r.beginUserPrompt(
      toolCall({ name: "exec_command", arguments: '{"cmd":"git status"}', toolCallId: "c1" }),
    );
    const before = printed().slice(0, printed().lastIndexOf("cmd:"));
    // Colours off, whether or not this renderer prints any; the ordinary letters; wrapping.
    for (const order of ["\x1b[0m", "\x1b(B", "\x0f", "\x1b[?7h"]) {
      expect(before.lastIndexOf(order)).toBeGreaterThan(before.lastIndexOf("\x1b[8m"));
    }
  });
});
