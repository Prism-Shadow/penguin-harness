// @vitest-environment jsdom
/**
 * Web addresses in a conversation's plain text — a tool call's output and the stop marker's
 * cause — are the conversation's links (MessageStream, through its link resolver), clicked the
 * way a reply's links are.
 *
 * - Given a settled command whose output prints a URL, the output shows it as a link, and a
 *   plain click on it goes to the modules that open web links (`ChatModule.linkActions`' `open`:
 *   the desktop's built-in browser); when one takes it, no new tab opens.
 * - Given a stop marker whose cause carries a URL, the URL is a link, and its plain click goes
 *   the same way.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { setLinkActions } from "@prismshadow/penguin-library-session/web/chat/link-actions";
import { type ChatItem, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const DOCS = "https://docs.example.test/guide?step=2";
const BILLING = "https://platform.example.test/billing";

const CTX: StreamRenderContext = {
  pendingApprovals: new Map(),
  onApprove: async () => {},
  origin: [],
  taskRunning: false,
};

/** The one module boundary: a link action that takes every plain click it is offered. */
const open = vi.fn((_href: string) => true);

beforeEach(() => {
  open.mockClear();
  setLinkActions([
    { action: { row: () => null, subscribe: () => () => {}, open }, from: "browser-under-test" },
  ]);
  // jsdom has no `matchMedia`; the theme asks it for the system's light or dark.
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // The Expanded display mode: the work group and its steps are open, output on screen.
  stubLocalStorage(memoryStorage({ "penguin.activityDisplayMode": "expanded" }));
});

afterEach(async () => {
  setLinkActions([]);
  await unmountAll();
  vi.unstubAllGlobals();
});

async function showStream(items: ChatItem[]): Promise<HTMLElement> {
  const { container } = await mount(
    createElement(
      ThemeProvider,
      null,
      createElement(
        MemoryRouter,
        { initialEntries: ["/chat/s-1"] },
        createElement(MessageStream, { items, version: 1, ctx: CTX, onAddExcerpt: () => {} }),
      ),
    ),
  );
  return container;
}

/** The rendered anchor whose href is exactly `href`, if any. */
const linkTo = (container: HTMLElement, href: string): HTMLAnchorElement | null =>
  [...container.querySelectorAll("a")].find((a) => a.getAttribute("href") === href) ?? null;

/** Clicks `link` and says whether the page was left to follow it (false: a handler took it). */
async function followed(link: Element): Promise<boolean> {
  let prevented = false;
  const record = (event: Event) => (prevented = event.defaultPrevented);
  document.addEventListener("click", record);
  try {
    await click(link);
  } finally {
    document.removeEventListener("click", record);
  }
  return !prevented;
}

describe("web addresses in a conversation's plain text", () => {
  it("a tool output's URL is a link whose plain click the link actions open", async () => {
    const container = await showStream([
      {
        kind: "tool_call",
        id: 1,
        toolCallId: "call_1",
        name: "exec_command",
        argumentsText: '{"cmd":"cat README.md"}',
        callStreaming: false,
        callComplete: true,
        output: `See ${DOCS}，then run the tests.\n`,
        outputStreaming: false,
        outputComplete: true,
      },
    ]);
    const link = linkTo(container, DOCS);
    expect(link).not.toBeNull();
    expect(link!.textContent).toBe(DOCS);
    expect(link!.closest("pre")!.textContent).toBe(`See ${DOCS}，then run the tests.\n`);
    expect(await followed(link!)).toBe(false);
    expect(open).toHaveBeenCalledExactlyOnceWith(DOCS);
  });

  it("a stop marker's URL is a link whose plain click the link actions open", async () => {
    const container = await showStream([
      {
        kind: "abort",
        id: 1,
        errorCode: "hook_denied",
        errorMessage: `quota exceeded, see ${BILLING}`,
      },
    ]);
    const link = linkTo(container, BILLING);
    expect(link).not.toBeNull();
    expect(link!.textContent).toBe(BILLING);
    expect(await followed(link!)).toBe(false);
    expect(open).toHaveBeenCalledExactlyOnceWith(BILLING);
  });
});
