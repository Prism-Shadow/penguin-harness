// @vitest-environment jsdom
import { createElement as h, type ReactElement } from "react";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  compactionBegin,
  compactionEnd,
  sessionMeta,
  taskBegin,
  userText,
} from "@prismshadow/amsp";
import { MessageItems } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import {
  LocaleProvider,
  ThemeProvider,
  createStreamModel,
  pushMessages,
} from "@prismshadow/penguin-web/internal";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

/*
 * A compaction that ends before it wrote anything loses its steps while its card stands. The card
 * asked for one hook fewer then, React threw, and the page showed its error screen in place of the
 * whole conversation.
 */

beforeEach(() => {
  stubLocalStorage(memoryStorage());
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
});
afterEach(unmountAll);

type ItemsProps = Parameters<typeof MessageItems>[0];

const page = (items: unknown[]): ReactElement =>
  h(
    MemoryRouter,
    null,
    h(
      LocaleProvider,
      null,
      h(
        ThemeProvider,
        null,
        h(MessageItems, {
          items: [...items],
          ctx: {
            origin: [],
            pendingApprovals: new Map(),
            onApprove: async () => {},
            taskRunning: true,
          },
        } as unknown as ItemsProps),
      ),
    ),
  );

for (const status of ["aborted", "fatal", "completed"] as const) {
  it(`keeps the conversation when a compaction ends "${status}" before it wrote anything`, async () => {
    const model = createStreamModel();
    pushMessages(model, [
      sessionMeta({
        session_id: "s1",
        provider: "deepseek",
        model_id: "x",
        model_context_window: 131072,
        system_prompt: "",
        agent_state: "/a",
        workspace: "/w",
        source: "user",
      }),
      taskBegin(),
      userText("the message before"),
      compactionBegin({ reason: "manual", mode: "summarize", context: 60000, turns: 1 }),
    ]);
    const view = await mount(page(model.items));
    pushMessages(model, [
      compactionEnd({ reason: "manual", mode: "summarize", status, attempt: 1 }),
    ]);
    await view.rerender(page(model.items));
    expect(document.body.textContent).toContain("the message before");
    expect(document.querySelectorAll("[data-slot='activity-card']").length).toBeGreaterThan(0);
  });
}
