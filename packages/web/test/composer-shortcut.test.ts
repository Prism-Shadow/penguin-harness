// @vitest-environment jsdom
/**
 * - By default, Shift+Enter and IME confirmation leave the draft alone. Enter sends it once.
 * - With Mod+Enter selected, a new chat keeps both newline keys native and creates no Session
 *   until the exact send chord arrives, then submits the whole multiline message.
 * - Changing the send key on Settings › Chat takes effect on an open channel draft and follows the account.
 * - A slash command takes the send chord without sending the draft.
 * - A Mac channel uses the same account choice. Enter picks a mention first, then only
 *   Command+Enter sends the message.
 */
import { createElement as h } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChannelComposer } from "@prismshadow/penguin-library-organization/web/company/channel-composer";
import { CompanyProvider } from "@prismshadow/penguin-library-organization/web/company/company-state";
import { ChatPage } from "../../../library/setting/src/web/pages/chat/page";
import { BackgroundProvider } from "../src/state/background";
import { ThemeProvider } from "../src/state/theme";
import { flushAccountSync } from "../src/lib/account-sync/sync";
import { setPlatformForTests } from "../src/lib/shortcuts/platform";
import { S } from "../src/lib/strings";
import { button, click, hasButton, run, type, unmountAll, waitFor } from "./helpers/dom";
import { draftWorld, mountDraft, mountInWorld } from "./helpers/draft-world";

// Use the draft world's event stream and request recorder.
vi.mock("../test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("../src/api/socket")>();
  const { socketWorld } = await import("./helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

afterEach(async () => {
  await unmountAll();
  setPlatformForTests(null);
  localStorage.clear();
  sessionStorage.clear();
});

const CHAT_PAGE = {
  sub: [],
  machine: null,
  model: { viewer: { isAdmin: false, sessionVia: "password" }, contributed: [], categories: [] },
} as unknown as Parameters<typeof ChatPage>[0];

// The last one: the Chat page has a conversation on top, with a box of its own.
const composer = () => [...document.querySelectorAll("textarea")].at(-1)!;
const row = () => document.querySelector<HTMLElement>('[data-settings-anchor="send-shortcut"]')!;
const chosen = () => row().querySelector('[role="radio"][aria-checked="true"]')?.textContent;
async function choose(label: string) {
  const choices = [...row().querySelectorAll<HTMLElement>('[role="radio"]')];
  await click(choices.find((choice) => choice.textContent === label)!);
  await waitFor(() => chosen() === label);
}

/** An uncancelled key leaves the browser free to insert a newline or accept an IME candidate. */
async function press(init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    key: "Enter",
    ...init,
  });
  await run(() => composer().dispatchEvent(event));
  return event.defaultPrevented;
}

async function draft(text: string) {
  await mountDraft();
  await waitFor(() => composer() !== null);
  await type(composer(), text);
  await waitFor(() => hasButton(S.chat.send) && !button(S.chat.send).disabled, 40);
}

describe("message send shortcut", () => {
  it("sends on Enter by default, leaving Shift+Enter and IME confirmation alone", async () => {
    const world = draftWorld();
    await draft("Ready");
    expect(await press({ shiftKey: true })).toBe(false);
    expect(await press({ isComposing: true })).toBe(false);
    expect(world.creates()).toEqual([]);

    expect(await press()).toBe(true);
    await waitFor(() => world.tasks().length > 0);
    expect(world.tasks()).toHaveLength(1);
  });

  it("leaves newlines native and waits for Ctrl+Enter before starting the Session", async () => {
    setPlatformForTests("windows");
    const world = draftWorld({ account: { sendShortcut: "mod-enter" } });
    await draft("First line");
    expect(await press()).toBe(false);
    expect(await press({ shiftKey: true })).toBe(false);
    expect(await press({ ctrlKey: true, isComposing: true })).toBe(false);
    expect(await press({ ctrlKey: true, altKey: true })).toBe(false);
    expect(await press({ ctrlKey: true, key: "a" })).toBe(false);
    expect(world.creates()).toEqual([]);

    const text = "First line\nSecond line";
    await type(composer(), text);
    expect(await press({ ctrlKey: true })).toBe(true);
    await waitFor(() => world.tasks().length > 0);
    expect(world.tasks().map((task) => task.body)).toMatchObject([
      { input: [{ type: "text", text }] },
    ]);
  });

  it("changes the send key on an open draft immediately and saves it to the account", async () => {
    setPlatformForTests("linux");
    const world = draftWorld({ account: { sendShortcut: "unknown" } });
    const onSend = vi.fn(async () => true);
    await mountInWorld(
      h(
        ThemeProvider,
        null,
        h(
          CompanyProvider,
          null,
          h(BackgroundProvider, null, h(ChatPage, CHAT_PAGE)),
          h(ChannelComposer, {
            channel: "general",
            candidates: [],
            names: new Map(),
            initialText: "Draft",
            onSend,
          }),
        ),
      ),
    );
    await waitFor(() => row() !== null);
    expect(chosen()).toBe("Enter");
    await choose("Ctrl+Enter");
    expect(chosen()).toBe("Ctrl+Enter");
    expect(await press()).toBe(false);
    expect(onSend).not.toHaveBeenCalled();
    expect(composer().value).toBe("Draft");
    await flushAccountSync();
    const writes = world.fetch.requests.filter(
      (r) => r.path === "/api/me/prefs" && r.method === "PUT",
    );
    expect(writes.map((r) => r.body)).toContainEqual(
      expect.objectContaining({ sendShortcut: "mod-enter" }),
    );

    await choose("Enter");
    expect(await press()).toBe(true);
    expect(onSend).toHaveBeenCalledExactlyOnceWith("Draft");
  });

  it("gives a slash command priority over the send chord", async () => {
    setPlatformForTests("linux");
    const world = draftWorld({ account: { sendShortcut: "mod-enter" } });
    await draft("Review /goal");
    expect(await press({ ctrlKey: true })).toBe(true);
    expect(composer().value.trim()).toBe("Review");
    expect(world.creates()).toEqual([]);
  });

  it("picks a channel mention with Enter and sends with Command+Enter on a Mac", async () => {
    setPlatformForTests("mac");
    draftWorld({ account: { sendShortcut: "mod-enter" } });
    const onSend = vi.fn(async (_message: string) => true);
    await mountInWorld(
      h(ChannelComposer, {
        channel: "general",
        candidates: [{ principal: "user:alice", id: "alice", kind: "member", label: "alice" }],
        names: new Map(),
        onSend,
      }),
    );
    await waitFor(() => composer() !== null);
    await type(composer(), "Hi @al");
    expect(await press({ shiftKey: true })).toBe(false);
    expect(await press({ isComposing: true })).toBe(false);
    expect(composer().value).toBe("Hi @al");
    expect(await press()).toBe(true);
    expect(composer().value.trim()).toBe("Hi @alice");
    expect(await press()).toBe(false);
    expect(await press({ ctrlKey: true })).toBe(false);
    expect(await press({ ctrlKey: true, metaKey: true })).toBe(false);
    expect(onSend).not.toHaveBeenCalled();

    expect(await press({ metaKey: true })).toBe(true);
    expect(onSend).toHaveBeenCalledExactlyOnceWith("Hi @alice");
  });
});
