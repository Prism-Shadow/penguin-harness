// @vitest-environment jsdom
/**
 * A tool call's line with less room than what it says (tool-call-card.tsx).
 *
 * - Given the line shows the path whole, when the call is opened, then the path isn't said again.
 * - Given the line cuts it, then the opened call says it whole, also when the width changes later:
 *   without a pointer the rest of it can be read nowhere else.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { SessionToolCall } from "@prismshadow/penguin-library-session/web/chat/tool-call-card";
import { ThemeProvider, type ToolCallItem } from "@prismshadow/penguin-web/internal";
import { click, mount, run, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

const PATH = "a-folder/another-one/the-file-that-was-meant.md";
const item: ToolCallItem = {
  kind: "tool_call",
  id: 1,
  toolCallId: "c1",
  name: "read_file",
  argumentsText: JSON.stringify({ file_path: PATH, limit: 20 }),
  callStreaming: false,
  callComplete: true,
  output: "",
  outputStreaming: false,
  outputComplete: true,
};

it("a path the line cuts is said whole in the opened call", async () => {
  const ctx = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
  };
  const { container } = await mount(h(ThemeProvider, null, h(SessionToolCall, { item, ctx })));
  const inTheLine = container.querySelector<HTMLElement>(
    "[data-detail=file_path] [data-slot=truncate]",
  )!;
  // What the kit writes there once it has measured, which a test's document can't.
  const cut = (how: string) => run(() => (inTheLine.dataset.cut = how));
  const values = () =>
    [...container.querySelectorAll("[data-slot=tool-parameter-value]")].map((v) => v.textContent);

  await click(container.querySelector("button[aria-expanded]")!);
  expect(values()).toEqual(["20"]);
  await cut("stem");
  expect(values()).toEqual([PATH, "20"]);
  await cut("none");
  expect(values()).toEqual(["20"]);

  await click(container.querySelector("button[aria-expanded]")!);
  await cut("collapsed");
  await click(container.querySelector("button[aria-expanded]")!);
  expect(values()).toEqual([PATH, "20"]);
});
