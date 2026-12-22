// @vitest-environment jsdom
/**
 * Pasting and dropping into a channel's message box, which takes text only:
 * - Given cells copied in Excel (text, HTML and a drawing of them), the paste is left to the box,
 *   and nothing is said.
 * - Given a screenshot or a csv, pasted or dropped, it is refused in words.
 */
import { act, createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Toaster } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";
import { ChannelComposer } from "@prismshadow/penguin-library-organization/web/company/channel-composer";
import { mount, settle, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

const DRAWN = new File(["x"], "image.png", { type: "image/png" });
const CSV = new File(["region,total\n"], "sales.csv", { type: "text/csv" });

beforeEach(async () => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  // jsdom has none; a box that stages files draws its previews from it.
  URL.createObjectURL = () => "blob:preview";
  URL.revokeObjectURL = () => {};
  const box = h(ChannelComposer, {
    channel: "dev",
    candidates: [],
    names: new Map(),
    onSend: async () => true,
  });
  await mount(h("div", null, box, h(Toaster)));
});
afterEach(unmountAll);

/** Hands the box a clipboard or a drag; answers whether it was left to insert it its own way. */
async function hand(
  how: "paste" | "drop",
  files: readonly File[],
  data: Record<string, string> = {},
): Promise<boolean> {
  const event = new Event(how, { bubbles: true, cancelable: true });
  Object.defineProperty(event, how === "paste" ? "clipboardData" : "dataTransfer", {
    value: {
      types: ["Files", ...Object.keys(data)],
      items: files.map((file) => ({ kind: "file", type: file.type, getAsFile: () => file })),
      files,
      getData: (type: string) => data[type] ?? "",
    },
  });
  await act(async () => {
    document.querySelector("textarea")!.dispatchEvent(event);
  });
  await settle();
  return !event.defaultPrevented;
}
const page = () => document.body.textContent ?? "";

describe("a channel's message box", () => {
  it("leaves cells copied in Excel to the box, and says nothing", async () => {
    const left = await hand("paste", [DRAWN], {
      "text/plain": "North\t120",
      "text/html": "<table><tr><td>North</td><td>120</td></tr></table>",
    });
    expect(left).toBe(true);
    expect(page()).not.toContain(S.chat.textOnlyBox);
  });

  it.each([
    ["a pasted screenshot", "paste", DRAWN, {}],
    ["a pasted csv", "paste", CSV, { "text/plain": "sales.csv" }],
    ["a dropped csv", "drop", CSV, {}],
  ] as const)("refuses %s in words", async (_, how, file, data) => {
    expect(await hand(how, [file], data)).toBe(false);
    expect(page()).toContain(S.chat.textOnlyBox);
  });
});
