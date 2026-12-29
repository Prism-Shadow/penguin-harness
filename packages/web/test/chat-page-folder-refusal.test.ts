// @vitest-environment jsdom
/**
 * A chat whose folder is gone, on the chat page.
 *
 * - Given the server refuses to compact it for its folder, then the line over the message box says
 *   so and no toast repeats it. Any other refusal is a toast.
 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createElement as h } from "react";
import { Route, Routes } from "react-router";
import { Toaster } from "@prismshadow/penguin-ui";
import { ChatPage } from "@prismshadow/penguin-library-session/web/chat/chat-page";
import { CompanyContext } from "../src/lib/company-context";
import type { CompanyContextValue } from "../src/lib/company-context";
import { S } from "../src/lib/strings";
import { ThemeProvider } from "../src/state/theme";
import { AGENT_ID, PROJECT_ID, draftWorld, mountInWorld } from "./helpers/draft-world";
import { run, type, unmountAll } from "./helpers/dom";
import { json } from "./helpers/fetch";

// The page's socket is the test's to drive, as in draft-send.test.ts.
vi.mock("./socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("./socket-stand-in")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

/** Lets real time pass until `ready` holds: the page reads on by timers. */
async function until(ready: () => boolean, ms = 8_000): Promise<void> {
  const end = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > end) throw new Error("the page never reached the awaited state");
    await run(() => new Promise((resolve) => setTimeout(resolve, 20)));
  }
}

let trouble: boolean;
let asked: number;

beforeEach(async () => {
  localStorage.clear();
  asked = 0;
  draftWorld({
    extra: ({ path }) => {
      if (path.endsWith("/messages")) return json({ messages: [] });
      if (path.endsWith("/files/stat"))
        return json({ existing: [], ...(trouble ? { workspaceTrouble: "missing" } : {}) });
      if (!path.endsWith("/compact")) return undefined;
      asked += 1;
      return json(
        {
          error: {
            code: "session_unrecoverable",
            message: "It can't go on.",
            ...(trouble ? { details: { workspaceTrouble: "missing" } } : {}),
          },
        },
        409,
      );
    },
  });
  await fetch(`/api/projects/${PROJECT_ID}/agents/${AGENT_ID}/sessions`, {
    method: "POST",
    body: "{}",
  });
});
afterEach(unmountAll);

it.each([
  ["the line alone says that the folder is gone", true],
  ["a toast says any other refusal", false],
])("%s", async (_, gone) => {
  trouble = gone;
  await mountInWorld(
    h(
      ThemeProvider,
      null,
      h(
        CompanyContext.Provider,
        { value: { workMode: "development" } as unknown as CompanyContextValue },
        h(Routes, null, h(Route, { path: "/chat/:sessionId?", element: h(ChatPage) })),
        h(Toaster),
      ),
    ),
    "/chat/session-1",
  );
  await until(() => document.querySelector("textarea") !== null);
  const box = document.querySelector("textarea")!;
  await type(box, "/compact");
  await run(() => box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  await until(() => asked === 1);
  const line = () => document.querySelector("[data-folder-gone]");
  // The page's other notices (no key yet) have the same slot.
  const refusals: string[] = ["It can't go on.", S.errors.byCode.workspace_missing];
  const said = () =>
    [...document.querySelectorAll("[data-slot=body]")]
      .map((e) => e.textContent)
      .filter((text) => refusals.includes(text));
  await until(() => (gone ? line() !== null : said().length > 0));
  await run(() => new Promise((resolve) => setTimeout(resolve, 100)));
  expect(line() !== null).toBe(gone);
  expect(said()).toEqual(gone ? [] : ["It can't go on."]);
});
