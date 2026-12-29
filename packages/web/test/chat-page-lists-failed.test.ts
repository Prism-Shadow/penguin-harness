// @vitest-environment jsdom
/**
 * The chat page while the list of Agents, or that of the models, can't be read.
 *
 * - Given an address that names no conversation, or one that isn't there, when the Agents can't be
 *   read, then the page says so with Retry and nothing in it is grey. The address stays.
 * - Given that, when the Agents can be read again, then Retry opens the last conversation.
 * - Given models that can't be read and a first message sent, then the page asks for them again by
 *   itself, and the message goes out once they are in.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { Route, Routes, useLocation } from "react-router";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import { CompanyContext } from "../src/lib/company-context";
import type { CompanyContextValue } from "../src/lib/company-context";
import { S } from "../src/lib/strings";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, PROJECT_ID, draftWorld, mountInWorld } from "./helpers/draft-world";
import { button, click, run, type, unmountAll } from "./helpers/dom";
import { apiError } from "./helpers/fetch";

// The page's socket is the test's to drive, as in draft-send.test.ts.
vi.mock("./socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("./socket-stand-in")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const address = () => document.querySelector("output")!.textContent;
const page = () => document.querySelector("section")!;
let down: boolean;

/** Lets real time pass until `ready` holds: the reads go on by timers. */
async function until(ready: () => boolean, ms = 8_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > end) throw new Error("the page never reached the awaited state");
    await run(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}

function Here() {
  return h("output", null, useLocation().pathname);
}

const open = (path: string) =>
  mountInWorld(
    h(
      ThemeProvider,
      null,
      h(
        CompanyContext.Provider,
        { value: { workMode: "development" } as unknown as CompanyContextValue },
        h(Here),
        h(
          Routes,
          null,
          h(Route, { path: "/chat/:sessionId?", element: h("section", null, h(ChatPage)) }),
        ),
      ),
    ),
    path,
  );

beforeEach(async () => {
  localStorage.clear();
  down = true;
  draftWorld({ agents: () => (down ? apiError(500, "internal") : undefined) });
  await fetch(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
    method: "POST",
    body: "{}",
  });
});
afterEach(unmountAll);

it.each(["/chat", "/chat/session-gone"])(
  "says at %s that the Agents can't be read",
  async (path) => {
    await open(path);
    await until(() => page().textContent!.includes(S.listFailed.agents));
    expect(page().querySelector(".animate-pulse")).toBeNull();
    expect(address()).toBe(path);
  },
);

it("opens the last conversation once they can", async () => {
  await open("/chat");
  await until(() => page().textContent!.includes(S.listFailed.agents));
  down = false;
  await click(button(S.common.retry));
  await until(() => address() === "/chat/session-1");
  expect(page().textContent).not.toContain(S.listFailed.agents);
});

it("sends the message that waits once the models that could not be read are in", async () => {
  await unmountAll();
  let asked = 0;
  const world = draftWorld({
    readModels: () => ((asked += 1) <= 2 ? apiError(500, "internal") : undefined),
  });
  await open("/chat/new");
  const box = () => document.querySelector("textarea")!;
  await until(() => box() !== null);
  await type(box(), "Look at the build");
  await until(() => asked > 0 && !button(S.chat.send).disabled);
  await click(button(S.chat.send));
  expect(world.creates()).toEqual([]);
  await until(() => /^\/chat\/session-/.test(address()!));
  expect(world.tasks()).toHaveLength(1);
});
