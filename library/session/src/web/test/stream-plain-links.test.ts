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
 * - Given a message the person sent with a URL in it, the URL in their bubble is a link that a
 *   plain click opens the same way; the bubble's text and what its Copy copies are the message
 *   as sent, and a Session id beside the URL still opens that conversation. A steer's URL is a
 *   link too, and a Session id inside a URL stays part of the URL.
 */
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type { StreamRenderContext } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import { setLinkActions } from "@prismshadow/penguin-library-session/web/chat/link-actions";
import { type ChatItem, LocaleProvider, S, ThemeProvider } from "@prismshadow/penguin-web/internal";
import { click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { memoryStorage, stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

const DOCS = "https://docs.example.test/guide?step=2";
const BILLING = "https://platform.example.test/billing";
const SESSION = "session-2026-11-02-08-40-00-a1b2c3d4";

/** The system clipboard, the boundary a bubble's Copy (the kit CopyButton) writes through. */
const writeClipboard = vi.fn(async (_text: string) => {});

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
  writeClipboard.mockClear();
  Object.defineProperty(navigator, "clipboard", {
    value: { writeText: writeClipboard },
    configurable: true,
  });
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
  delete (navigator as { clipboard?: unknown }).clipboard;
  await unmountAll();
  vi.unstubAllGlobals();
});

async function showStream(items: ChatItem[]): Promise<HTMLElement> {
  const { container } = await mount(
    createElement(
      LocaleProvider,
      null,
      createElement(
        ThemeProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: ["/chat/s-1"] },
          createElement(MessageStream, { items, version: 1, ctx: CTX, onAddExcerpt: () => {} }),
        ),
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

describe("web addresses in the person's own messages", () => {
  const sent = `Read ${DOCS}，and compare it with ${SESSION} please.`;

  it("a sent message's URL is a link whose plain click the link actions open", async () => {
    const container = await showStream([{ kind: "user_text", id: 1, text: sent }]);
    const link = linkTo(container, DOCS);
    expect(link).not.toBeNull();
    expect(link!.textContent).toBe(DOCS);
    expect(await followed(link!)).toBe(false);
    expect(open).toHaveBeenCalledExactlyOnceWith(DOCS);
  });

  it("the bubble shows and copies the message as sent, its Session id still a link", async () => {
    const container = await showStream([{ kind: "user_text", id: 1, text: sent }]);
    const link = linkTo(container, DOCS);
    expect(link).not.toBeNull();
    expect(link!.closest('[data-slot="bubble-content"]')!.textContent).toBe(sent);
    expect(linkTo(container, `/chat/${SESSION}`)?.textContent).toBe(SESSION);

    const copy = container.querySelector(`button[aria-label="${S.chat.copyMessage}"]`);
    expect(copy).not.toBeNull();
    await click(copy!);
    expect(writeClipboard).toHaveBeenCalledExactlyOnceWith(sent);
  });

  it("a Session id inside a URL stays part of the URL's link", async () => {
    const url = `https://app.example.test/share#${SESSION}`;
    const container = await showStream([{ kind: "user_text", id: 1, text: `Open ${url} now` }]);
    expect(linkTo(container, url)?.textContent).toBe(url);
    expect(linkTo(container, `/chat/${SESSION}`)).toBeNull();
  });

  it("a steer's URL is a link whose plain click the link actions open", async () => {
    const container = await showStream([
      { kind: "user_text", id: 1, text: "Start the review." },
      { kind: "user_steering", id: 2, text: `Also check ${BILLING}.` },
    ]);
    const link = linkTo(container, BILLING);
    expect(link).not.toBeNull();
    expect(link!.textContent).toBe(BILLING);
    expect(await followed(link!)).toBe(false);
    expect(open).toHaveBeenCalledExactlyOnceWith(BILLING);
  });
});
