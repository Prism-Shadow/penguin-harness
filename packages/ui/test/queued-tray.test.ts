/**
 * QueuedTray, QueuedRow and QueuedRowAction (src/components/chat/queued-tray/queued-tray.tsx):
 * messages waiting to go out, listed on the composer's top edge.
 *
 * - Given waiting messages, the tray is one named list with a row each, in order.
 * - Given a row, it reads its status, its text on one line, then what the text cannot show, then
 *   its actions — which are in the markup from the start, not waiting for the pointer.
 * - Given a row with nothing beyond its text, it shows no empty counts.
 */
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import {
  QueuedRow,
  QueuedRowAction,
  QueuedTray,
} from "../src/components/chat/queued-tray/queued-tray";
import { renderStatic } from "../src/testing";

const row = (text: string, meta?: string) =>
  createElement(QueuedRow, {
    key: text,
    status: "Queued",
    text,
    ...(meta !== undefined ? { meta } : {}),
    actions: createElement(QueuedRowAction, null, "Interrupt"),
  });

describe("QueuedTray", () => {
  it("is one named list with a row per waiting message, in order", () => {
    const html = renderStatic(
      createElement(QueuedTray, {
        label: "Queued steering",
        children: [row("first"), row("second")],
      }),
    );
    expect(html).toMatch(/^<ul [^>]*aria-label="Queued steering"/);
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html.indexOf("first")).toBeLessThan(html.indexOf("second"));
  });

  it("reads status, text on one line, counts, then actions that are always in view", () => {
    const html = renderStatic(row("look at\n\nthis   chart", "1 image"));
    const order = ["Queued", "look at this chart", "1 image", "Interrupt"].map((w) =>
      html.indexOf(w),
    );
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).not.toMatch(/opacity-0/);
  });

  it("shows no counts for a message that is only text", () => {
    const html = renderStatic(row("plain"));
    expect(html.match(/<span/g)).toHaveLength(3);
  });
});
