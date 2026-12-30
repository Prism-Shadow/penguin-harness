// @vitest-environment jsdom
/**
 * A tool call whose result a `tool_result` hook changed: the open card shows the text the model
 * read and names the hook, and the tool's own text is one press away, and back.
 */
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hookEvent, toolCall, toolCallOutput, userText } from "@prismshadow/amsp";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { SessionToolCall } from "@prismshadow/penguin-library-session/web/chat/tool-call-card";
import {
  S,
  ThemeProvider,
  createStreamModel,
  findToolCard,
  pushMessage,
} from "@prismshadow/penguin-web/internal";
import { button, click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  // jsdom has no `matchMedia`; the theme asks it for the system's light or dark.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(async () => {
  await unmountAll();
  vi.unstubAllGlobals();
});

it("shows what the model read, names the hooks, and shows the original on request", async () => {
  const model = createStreamModel();
  const changed = (name: string, result: string) =>
    hookEvent({ hook: "tool_result", name, output: { tool_call_id: "c1", result } });
  for (const record of [
    userText("Run the tests."),
    toolCall({ name: "exec_command", arguments: '{"cmd":"npm test"}', toolCallId: "c1" }),
    toolCallOutput({ output: "ok 1\nnot ok 2", toolCallId: "c1", status: "completed" }),
    changed("trim-tests", "not ok 2"),
    changed("add-note", "not ok 2 (known)"),
  ])
    pushMessage(model, record);
  const ctx = { origin: [], pendingApprovals: new Map() } as unknown as StreamRenderContext;
  const { container } = await mount(
    h(ThemeProvider, null, h(SessionToolCall, { item: findToolCard(model, [], "c1")!, ctx })),
  );
  await click(container.querySelector("button")!);
  expect(container.textContent).toContain("not ok 2 (known)");
  expect(container.textContent).not.toContain("ok 1");
  expect(container.textContent).toContain(S.chat.hookedResult(["trim-tests", "add-note"]));

  await click(button(container, S.chat.hookedResultOriginal));
  expect(container.textContent).toContain("ok 1");
  expect(container.textContent).not.toContain("(known)");
  await click(button(container, S.chat.hookedResultModel));
  expect(container.textContent).toContain("(known)");
});
