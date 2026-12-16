// @vitest-environment jsdom
/**
 * An editing tool's step in the conversation (tool-call-card.tsx, file-edit.tsx).
 *
 * - Opened, an edit that finished shows its diff at the lines it changed, in place of the raw
 *   arguments and output; a file that was created shows as added lines.
 * - One that failed, or whose overwrite was too large to show, keeps its arguments and output.
 * - Waiting for approval, an edit shows what it would replace as a diff, with no line numbers, and
 *   the whole path where the preview shortened it. Writing a whole file shows its content.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toolCall } from "@prismshadow/amsp";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { SessionToolCall } from "@prismshadow/penguin-library-session/web/chat/tool-call-card";
import { approvalKey, ThemeProvider } from "@prismshadow/penguin-web/internal";
import type { ToolCallItem } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage(memoryStorage());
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

type Args = Record<string, string>;

async function show(name: string, args: Args, result: Partial<ToolCallItem> | "waiting") {
  const argumentsText = JSON.stringify(args);
  const waiting = result === "waiting";
  const item = {
    kind: "tool_call",
    id: 1,
    toolCallId: "c1",
    name,
    argumentsText,
    callStreaming: false,
    callComplete: true,
    output: "",
    outputStreaming: false,
    ...(waiting ? {} : { outputStatus: "completed", ...result }),
  } as ToolCallItem;
  const pending = { toolCall: toolCall({ name, arguments: argumentsText, toolCallId: "c1" }) };
  const ctx = {
    pendingApprovals: new Map(waiting ? [[approvalKey([], "c1"), pending]] : []),
    onApprove: async () => {},
    origin: [],
    taskRunning: waiting,
  } as StreamRenderContext;
  const page = await mount(h(ThemeProvider, null, h(SessionToolCall, { item, ctx })));
  if (!waiting) await click(page.container.querySelector("button[aria-expanded=false]")!);
  return page.container;
}

const rows = (page: HTMLElement) =>
  [...page.querySelectorAll("tr[data-kind]")].map((row) => row.textContent);

const EDIT = { file_path: "src/app/main.ts", old_string: "b", new_string: "c" };

describe("a finished edit", () => {
  it("shows the diff the tool reported instead of its raw output", async () => {
    const output = 'Replaced 1 occurrence in "src/app/main.ts".\n@@ -7,2 +7,2 @@\n a\n-b\n+c';
    const page = await show("edit_file", EDIT, { output });
    expect(rows(page)).toEqual(["77 a", "8-b", "8+c"]);
    expect(page.textContent).not.toContain("old_string");
    expect(page.textContent).not.toContain("Replaced 1");
  });

  it("shows a created file as added lines", async () => {
    const args = { file_path: "new.ts", content: "one\ntwo\n" };
    const page = await show("write_file", args, { output: 'Created "new.ts" (2 lines)' });
    expect(rows(page)).toEqual(["1+one", "2+two"]);
  });

  it.each([
    ["failed", { outputStatus: "fatal" as const, output: "old_string was not found" }],
    ["was too large to show", { output: "+900/−800 lines vs the previous content" }],
  ])("keeps its arguments and output when it %s", async (_why, result) => {
    const page = await show("edit_file", EDIT, result);
    expect(rows(page)).toEqual([]);
    expect(page.textContent).toContain("old_string");
    expect(page.textContent).toContain(result.output);
  });
});

describe("an edit waiting for approval", () => {
  it("shows what it would replace", async () => {
    const page = await show("edit_file", { ...EDIT, file_path: "lib/src/app/main.ts" }, "waiting");
    expect(rows(page)).toEqual(["-b", "+c"]);
    expect(page.textContent).toContain("lib/src/app/main.ts");
  });

  it("shows the content of a whole file", async () => {
    const page = await show("write_file", { file_path: "new.ts", content: "one\n" }, "waiting");
    expect(rows(page)).toEqual([]);
    expect(page.textContent).toContain("one");
  });
});
