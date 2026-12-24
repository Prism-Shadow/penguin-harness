/**
 * The notification for a finished conversation (src/notices.ts, and its page's end in
 * src/notice-bridge.ts).
 *
 * - Given several windows whose pages all report a finish, there is one notification; the next
 *   finish of that conversation makes the next one, in place of the first.
 * - Given a window of the App in front, there is none, and a late report from another window makes
 *   none either once the person has looked away.
 * - Given a click, the window that shows the conversation comes forward; with none, the main window
 *   does and is told to go there. No other window hears of it.
 * - Given a trial, it is shown also with a window in front, and the page hears whether the system
 *   took it.
 * - Given the App's own page asks for the system's notification settings, the shell opens them; the
 *   page is offered it only where the system has an address for them.
 * - Given a message from a page that is not the App's, or one that is no notice, nothing happens.
 */
import { describe, expect, it, vi } from "vitest";
import { NOTICE_CHANNEL, noticeBridge } from "../src/notice-bridge.js";
import {
  LATE_REPORT_MS,
  TRIAL_ANSWER_MS,
  installNotices,
  notificationSettingsUrl,
  showTrial,
} from "../src/notices.js";

const CHAT = "session-2026-12-23-03-16-00-0a1b2c3d";

/** The shell with the main window and more, each with a page that carries the bridge. */
function shell(...paths: string[]) {
  const seen = {
    now: 0,
    settings: 0,
    allowed: true,
    tried: [] as string[],
    front: false,
    raised: [] as Array<{ body: string; click: () => void; up: boolean }>,
    forward: [] as string[],
    opened: [] as string[],
  };
  const receive: Record<string, (event: { page: object | null }, value: unknown) => unknown> = {};
  const windows = paths.map((path, index) => ({ name: index === 0 ? "main" : `w${index}`, path }));
  installNotices<(typeof windows)[number], { page: object | null }>(
    {
      on: (channel, listener) => void (receive[channel] = listener),
      handle: (channel, listener) => void (receive[channel] = listener),
    },
    {
      ownPage: (event) => event.page,
      watched: () => seen.front,
      windows: () => windows,
      pathOf: (window) => window.path,
      raise: ({ body }, click) => {
        const notification = { body, click, up: true };
        seen.raised.push(notification);
        return () => void (notification.up = false);
      },
      bringForward: (window) => void seen.forward.push(window.name),
      openInMain: (sessionId) => void seen.opened.push(sessionId),
      trial: async ({ body }) => {
        seen.tried.push(body);
        return seen.allowed;
      },
      openSettings: () => void (seen.settings += 1),
      now: () => seen.now,
    },
  );
  const pageOf = (page: object | null) =>
    noticeBridge(
      {
        on: () => undefined,
        send: (channel, value) => void receive[channel]!({ page }, value),
        invoke: async (channel, value) => receive[channel]!({ page }, value),
      },
      "darwin",
    );
  const pages = windows.map((window) => pageOf(window));
  const finished = (body = "done") => ({ sessionId: CHAT, title: "Finished", body });
  return {
    seen,
    windows,
    pages,
    stranger: pageOf(null),
    finished,
    receive: (v: unknown) => receive[NOTICE_CHANNEL.finished]!({ page: {} }, v),
  };
}

describe("a conversation that finishes", () => {
  it("is told once, however many windows are open", () => {
    const { seen, pages, finished } = shell("/", "/agents", "/chat/new");
    for (const page of pages) page.finished(finished());
    expect(seen.raised).toHaveLength(1);
  });

  it("is told again the next time, in place of the first", () => {
    const { seen, pages, finished } = shell("/", "/agents");
    for (const page of pages) page.finished(finished("first"));
    seen.now += 15_000;
    // The windows need not report in the same order.
    for (const page of pages.toReversed()) page.finished(finished("second"));
    expect(seen.raised.map(({ body, up }) => [body, up])).toEqual([
      ["first", false],
      ["second", true],
    ]);
  });

  it("is told by a window opened since, when the one that told the last is gone", () => {
    const { seen, pages, finished } = shell("/", "/agents");
    pages[0]!.finished(finished());
    seen.now += LATE_REPORT_MS;
    pages[1]!.finished(finished());
    expect(seen.raised).toHaveLength(2);
  });

  it("is not told while the person looks at the App, nor afterwards by a late window", () => {
    const { seen, pages, finished } = shell("/", "/agents");
    seen.front = true;
    pages[0]!.finished(finished());
    seen.front = false;
    seen.now += 5_000;
    pages[1]!.finished(finished());
    expect(seen.raised).toEqual([]);
  });
});

describe("a click on the notification", () => {
  it("brings the window forward that shows the conversation, and moves no page", () => {
    const { seen, pages, finished } = shell("/", "/agents", `/chat/${CHAT}`);
    pages[1]!.finished(finished());
    seen.raised[0]!.click();
    expect([seen.forward, seen.opened]).toEqual([["w2"], []]);
  });

  it("goes by what the windows show at that moment, and else to the main window", () => {
    const { seen, windows, pages, finished } = shell("/", `/chat/${CHAT}`);
    pages[1]!.finished(finished());
    windows[1]!.path = "/agents";
    seen.raised[0]!.click();
    expect([seen.forward, seen.opened]).toEqual([[], [CHAT]]);
  });
});

it("tells the page which conversation to show, until it stops listening", () => {
  let deliver!: (event: unknown, ...args: unknown[]) => void;
  const ipc = {
    on: (channel: string, listener: typeof deliver) => {
      expect(channel).toBe(NOTICE_CHANNEL.open);
      deliver = listener;
    },
    send: () => undefined,
    invoke: async () => undefined,
  };
  const bridge = noticeBridge(ipc, "darwin");
  const opened: string[] = [];
  const stop = bridge.onOpen((sessionId) => opened.push(sessionId));
  deliver({}, CHAT);
  deliver({}, { sessionId: CHAT });
  stop();
  deliver({}, CHAT);
  expect(opened).toEqual([CHAT]);
});

it("takes nothing from another page, and nothing that is no notice", () => {
  const { seen, stranger, finished, receive } = shell("/");
  stranger.finished(finished());
  for (const value of [null, "done", {}, { ...finished(), sessionId: "../settings" }])
    receive(value);
  expect(seen.raised).toEqual([]);
});

it("opens the system's notification settings for the App's own page, where they have an address", () => {
  const { seen, pages, stranger } = shell("/");
  stranger.openSettings!();
  expect(seen.settings).toBe(0);
  pages[0]!.openSettings!();
  expect(seen.settings).toBe(1);

  const ipc = { on: () => undefined, send: () => undefined, invoke: async () => undefined };
  for (const platform of ["darwin", "win32", "linux"]) {
    const offered = noticeBridge(ipc, platform).openSettings !== undefined;
    expect(offered, platform).toBe(notificationSettingsUrl(platform, "app.id") !== null);
  }
});

it("shows a trial also in front, and tells the page whether the system took it", async () => {
  const { seen, pages, stranger } = shell("/");
  const text = { title: "Finished", body: "a trial" };
  seen.front = true;
  expect(await pages[0]!.tryNotice(text)).toBe(true);
  seen.allowed = false;
  expect(await pages[0]!.tryNotice(text)).toBe(false);
  expect(seen.tried).toEqual(["a trial", "a trial"]);
  seen.allowed = true;
  expect(await stranger.tryNotice(text)).toBe(false);
  expect(seen.tried).toHaveLength(2);
});

it("waits for the system's word on a trial, and takes silence for a yes", async () => {
  vi.useFakeTimers();
  try {
    const trial = () => {
      const heard: Record<string, (event: unknown, error: string) => void> = {};
      const on = (event: string, listener: (event: unknown, error: string) => void) =>
        void (heard[event] = listener);
      let answer: boolean | undefined;
      void showTrial({ on, show: () => undefined }, () => undefined).then((a) => (answer = a));
      return { heard, answer: () => answer };
    };
    const [shown, refused, silent] = [trial(), trial(), trial()];
    // The person may take a while over macOS's question.
    await vi.advanceTimersByTimeAsync(TRIAL_ANSWER_MS - 1);
    expect([shown, refused, silent].map((t) => t.answer())).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
    shown.heard["show"]!({}, "");
    refused.heard["failed"]!({}, "not allowed");
    await vi.advanceTimersByTimeAsync(0);
    expect([shown.answer(), refused.answer(), silent.answer()]).toEqual([true, false, undefined]);
    await vi.advanceTimersByTimeAsync(1);
    expect(silent.answer()).toBe(true);
  } finally {
    vi.useRealTimers();
  }
});
