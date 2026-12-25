// @vitest-environment jsdom
/**
 * The notice that PenguinHarness itself is out of reach (lib/server-reach.ts and the shell's
 * banner), over the page's real socket client. Where it stands, and that it moves nothing, needs a
 * layout: e2e/server-away.spec.mjs.
 *
 * - Given the connection drops for a moment, when it is back within the grace, then nothing is
 *   said.
 * - Given the server is gone, then the page says so in one banner, which stays for as long as it
 *   is true, says what to do once it has lasted, and goes by itself when the server answers.
 * - Given nothing on the page waits for the server, when the banner stands, then the page still
 *   keeps trying, and a press on its button asks at once.
 * - Given a request finds no server while the banner says so, then no toast says it again; given
 *   it failed in a drop that turned out a blip, then its toast comes once that is known.
 * - Given a server that hangs or a line that died (the connection stands, and nothing comes over
 *   it), when a request goes unanswered, then the banner comes within seconds and no toast; when
 *   nothing is asked, once two beats stay out. It goes with the next word of the server, and its
 *   button makes a new connection.
 * - Given a request that only its endpoint left unanswered, then the server is not said to be
 *   away, however silent the line is meanwhile: it still answers what the page asks to find out.
 * - Given a request the server refused, then its toast comes as ever.
 */
import { act, createElement } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const { FakeSocket } = await vi.hoisted(async () => {
  const module = await import("./fake-socket");
  (globalThis as { WebSocket?: unknown }).WebSocket = module.FakeSocket;
  return module;
});

import { hearToasts } from "./helpers/toasts";
import { ApiError } from "../src/api/client";
import { postRetryNow } from "../src/api/endpoints";
import { ANSWER_TIMEOUT_MS, SILENT_CALL_MS } from "../src/api/socket";
import { AWAY_GRACE_MS, AWAY_LONG_MS } from "../src/lib/server-reach";
import { S } from "../src/lib/strings";
import { toastApiError } from "../src/lib/toast-api-error";
import { ServerAwayNotice } from "../src/web-app/server-away-notice";
import { mount, unmountAll } from "./helpers/dom";
// The page's own socket: the real client here, since this suite scripts a WebSocket.
import { apiSocket } from "./socket-stand-in";

let up = true;
const banner = () => document.querySelector<HTMLElement>("[data-server-away]");
const tryNow = () => [...banner()!.querySelectorAll("button")].at(-1)!;
let heard: ReturnType<typeof hearToasts>;
const toasts = () => heard.map(([, text]) => text);
const last = () => FakeSocket.instances[FakeSocket.instances.length - 1]!;

/** Lets the clock run, and completes whatever handshake the page began while the server is up. */
async function pass(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
  if (up && !apiSocket.isOpen() && FakeSocket.instances.length > 0)
    await act(async () => last().open());
}

const goAway = () =>
  act(async () => {
    up = false;
    last().drop();
  });

/** The server is back, and the page finds it within the grace: one reconnect, in small steps. */
async function backAtOnce(): Promise<void> {
  up = true;
  for (let ms = 0; ms < AWAY_GRACE_MS - 200; ms += 100) await pass(100);
  expect(apiSocket.isOpen()).toBe(true);
}

const unreached = () => new ApiError(0, "network_error", S.errors.networkError);

beforeEach(async () => {
  vi.useFakeTimers();
  FakeSocket.instances = [];
  up = true;
  vi.stubGlobal("fetch", async () => {
    if (!up) throw new TypeError("Failed to fetch");
    return new Response(JSON.stringify({ user: { userId: "admin" } }), { status: 200 });
  });
  heard = hearToasts();
  await mount(createElement(ServerAwayNotice));
  void apiSocket.ready();
  await pass(0);
  expect(apiSocket.isOpen()).toBe(true);
});
afterEach(async () => {
  vi.restoreAllMocks();
  // Back for the next scenario: no reconnect may still be booked on the clock that goes away.
  up = true;
  for (let i = 0; i < 60 && !apiSocket.isOpen(); i += 1) await pass(1_000);
  await unmountAll();
  apiSocket.identityChanged();
  vi.clearAllTimers();
  vi.useRealTimers();
});

it("says nothing about a drop that is over at once", async () => {
  await goAway();
  await backAtOnce();
  await pass(AWAY_LONG_MS);
  expect(banner()).toBeNull();
});

it("says so for as long as it lasts, then goes by itself", async () => {
  await goAway();
  await pass(AWAY_GRACE_MS);
  expect(banner()?.textContent).toContain(S.serverAway.title);
  expect(banner()?.textContent).toContain(S.serverAway.trying);
  await pass(AWAY_LONG_MS);
  expect(document.querySelectorAll("[data-server-away]")).toHaveLength(1);
  expect(banner()?.textContent).toContain(S.serverAway.long);
  await pass(10 * 60_000);
  expect(banner()).not.toBeNull();
  up = true;
  await pass(5_000); // the longest it waits between two attempts while it is on screen
  await pass(0);
  expect(apiSocket.isOpen()).toBe(true);
  expect(banner()).toBeNull();
});

it("asks at once when the person presses the button", async () => {
  await goAway();
  await pass(20_000);
  up = true;
  await act(async () => tryNow().click());
  await pass(0);
  expect(apiSocket.isOpen()).toBe(true);
  expect(banner()).toBeNull();
});

it("leaves the failures of an outage to the banner", async () => {
  await goAway();
  act(() => toastApiError(unreached())); // before the page knows what the drop is
  expect(toasts()).toEqual([]);
  await pass(AWAY_GRACE_MS);
  act(() => toastApiError(unreached()));
  await pass(AWAY_LONG_MS);
  expect(toasts()).toEqual([]);
});

const beat = () => act(async () => last().receive({ heartbeat: true }));
/** A write the server never answers, reported the way the pages do. */
async function writeInVain(): Promise<void> {
  void postRetryNow("s-1").catch(toastApiError);
  await pass(0);
}

it("notices a server that hangs, and that it goes on", async () => {
  await beat();
  await writeInVain();
  await pass(2 * SILENT_CALL_MS - 1);
  expect(banner()).toBeNull();
  await pass(1);
  expect(banner()?.textContent).toContain(S.serverAway.title);
  await pass(ANSWER_TIMEOUT_MS);
  expect(toasts()).toEqual([]);
  await beat();
  await pass(0);
  expect(banner()).toBeNull();
  expect(FakeSocket.instances).toHaveLength(1);

  // Nothing is asked of it: two beats that stay out say it as well.
  up = false;
  await pass(40_000 + AWAY_GRACE_MS);
  expect(banner()).not.toBeNull();
});

it("replaces the silent connection when the person presses the button", async () => {
  await writeInVain();
  await pass(ANSWER_TIMEOUT_MS + AWAY_GRACE_MS);
  await act(async () => tryNow().click());
  await pass(1_000);
  await pass(0);
  expect(FakeSocket.instances).toHaveLength(2);
  expect(banner()).toBeNull();
});

it("does not call the server away for one request it leaves unanswered", async () => {
  await writeInVain();
  const asked = last().sent.length;
  for (let ms = 0; ms < ANSWER_TIMEOUT_MS; ms += 100) {
    await pass(100);
    // The server's socket answers for itself what is not the endpoint's.
    for (const { id } of last()
      .sent.splice(asked)
      .map((text) => JSON.parse(text) as { id: number }))
      await act(async () => last().receive({ id, status: 421, body: "" }));
    expect(banner()).toBeNull();
  }
  expect(toasts()).toEqual([S.errors.noAnswer]);
});

it("reports a request that a blip cost, and whatever the server refused", async () => {
  await goAway();
  act(() => toastApiError(unreached()));
  await backAtOnce();
  expect(toasts()).toEqual([S.errors.networkError]);
  await goAway();
  await pass(AWAY_GRACE_MS);
  act(() => toastApiError(new ApiError(409, "agent_exists", "An agent named so exists")));
  expect(toasts()).toHaveLength(2);
});
