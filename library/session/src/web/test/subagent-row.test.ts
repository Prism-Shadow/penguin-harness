// @vitest-environment jsdom
/**
 * A subagent's row in the conversation (chat/subagent-chip.tsx) says how it is with the subagent, by
 * the server's list of those that run (chat/running-subagents.tsx).
 *
 * - Given a subagent in the background, whose call is over, then its row says that it runs, in sight
 *   and in its name, and says so no longer once the subagent has ended.
 * - Given another subagent runs, then the row of one that has ended says nothing.
 * - Given one that runs has asked something, then its row says that it waits.
 * - Given the call is still open and no list has come yet, then the row says that it runs.
 */
import { createElement as h } from "react";
import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { approvalKey, en, setActiveStrings, zh } from "@prismshadow/penguin-web/internal";
import type { PendingApproval } from "@prismshadow/penguin-web/internal";
import { RunningSubagentsProvider } from "@prismshadow/penguin-library-session/web/chat/running-subagents";
import { SessionSubagentChip } from "@prismshadow/penguin-library-session/web/chat/subagent-chip";
import { mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";

vi.mock("../../../../../packages/web/src/state/project", async (original) => ({
  ...(await original<object>()),
  useProject: () => ({ agents: [] }),
}));
vi.mock("../../../../../packages/web/src/state/sessions", async (original) => ({
  ...(await original<object>()),
  useSessions: () => ({ sessions: [] }),
}));

const one = (sessionId: string, running: boolean) => ({ sessionId, subagentId: null, running });
const page = (
  subagents: ReturnType<typeof one>[],
  { open = false, asks = false }: { open?: boolean; asks?: boolean } = {},
) =>
  h(
    RunningSubagentsProvider,
    { subagents, children: null },
    h(SessionSubagentChip, {
      sessionId: "child",
      model: null,
      running: open,
      ctx: {
        pendingApprovals: new Map(
          asks ? [[approvalKey(["child"], "call_1"), {} as PendingApproval]] : [],
        ),
        onApprove: async () => {},
        origin: [],
        taskRunning: false,
      },
    }),
  );
const row = () => document.querySelector("button")!;
const says = () => [
  row().getAttribute("data-status"),
  row().querySelector('[data-slot="subagent-chip-status"]')?.textContent ?? "",
  row().getAttribute("aria-label")!.split(" · ")[1] ?? "",
];

beforeAll(() => setActiveStrings(en));
afterAll(() => setActiveStrings(zh));
afterEach(unmountAll);

it("says that one in the background runs until it has ended", async () => {
  const { rerender } = await mount(page([one("child", true)]));
  expect(says()).toEqual(["running", "Running", "Running"]);
  await rerender(page([one("child", false)]));
  expect(says()).toEqual(["done", "", ""]);
  await rerender(page([one("child", false), one("other", true)]));
  expect(says()).toEqual(["done", "", ""]);
});

it("says that it waits rather than that it runs", async () => {
  await mount(page([one("child", true)], { asks: true }));
  expect(says()).toEqual(["waiting", "Waiting", "awaiting approval"]);
});

it("goes by the open call while no list has come", async () => {
  await mount(page([], { open: true }));
  expect(says()).toEqual(["running", "Running", "Running"]);
});
