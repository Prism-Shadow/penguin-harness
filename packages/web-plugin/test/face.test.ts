/**
 * The face a plugin's web half calls (src/index.ts), with the Web App's side (src/host.ts) played
 * by a stand-in host.
 *
 * - Before the Web App hands its host over, a host ability or a tone read throws, naming what was
 *   used, and nothing is an `ApiError`.
 * - Once handed over, every call reaches the host's own function with its arguments, and
 *   `ApiError` and the tone maps are the host's own.
 * - A plugin's table answers in the language on screen, and switches with it.
 * - A plugin's error codes are found in the language on screen; a code no table carries is not.
 * - The testing stand-in sends a plugin's request through the global fetch as JSON, throws the
 *   API error the server named and words it with the plugin's own text for that code, and
 *   records the toast, the Settings request, the dock opening and the download it cannot show.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ApiError,
  apiFetch,
  defineStrings,
  openChat,
  openModelSetup,
  openPanel,
  requestSettings,
  retryDownload,
  revealDownload,
  startDownload,
  subscribeUserEvents,
  toastApiError,
  toneInk,
  useCurrentProject,
  useFormatMoney,
  webLocale,
} from "../src/index";
import { contributedErrorText, provideWebHost, setWebLocale, type WebHost } from "../src/host";
import { provideTestHost } from "../src/testing";

class HostApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/** A host that records every call it is handed. */
function standInHost(calls: unknown[][]): WebHost {
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
    };
  const tones = { busy: "b", attention: "a", success: "s", link: "l", danger: "d", muted: "m" };
  return {
    ApiError: HostApiError,
    apiFetch: async <T>(path: string, options?: unknown) => {
      calls.push(["apiFetch", path, options]);
      return { ok: true } as T;
    },
    apiErrorText: () => "",
    failureOf: () => ({ text: "", report: null }),
    failureNode: () => null,
    toastApiError: record("toastApiError"),
    requestSettings: record("requestSettings"),
    navigate: record("navigate"),
    openChat: record("openChat"),
    openModelSetup: record("openModelSetup"),
    useCurrentProject: () => ({ projectId: "p", role: "owner" }),
    usePageCorner: () => null,
    openPanel: record("openPanel"),
    isTabShown: () => false,
    currentDockScope: () => "~none",
    isOpenPageDrag: () => false,
    formatDateTime: (iso) => iso,
    formatRelativeShort: (iso) => iso,
    formatRelativeLong: (iso) => iso,
    formatBytes: (bytes) => String(bytes),
    useFormatMoney: () => (usd) => `money ${usd}`,
    subscribeUserEvents: (listener) => {
      calls.push(["subscribeUserEvents", typeof listener]);
      return () => undefined;
    },
    startDownload: async (request) => {
      calls.push(["startDownload", request]);
      return "download-1";
    },
    useDownload: () => null,
    retryDownload: async (id) => {
      calls.push(["retryDownload", id]);
    },
    revealDownload: record("revealDownload"),
    toneInk: tones,
    toneSurface: tones,
    toneDot: tones,
  };
}

describe("the face's host abilities", () => {
  it("says which ability was used before the host was handed over", () => {
    expect(() => openPanel("board")).toThrow(/openPanel was used before the Web App provided/);
    expect(() => toneInk.danger).toThrow(/toneInk was used before/);
    expect(new HostApiError(500, "internal", "x") instanceof ApiError).toBe(false);
  });

  it("forwards every call to the host it was handed, with the host's own error class and tones", async () => {
    const calls: unknown[][] = [];
    provideWebHost(standInHost(calls));
    expect(await apiFetch("/api/board", { method: "POST", body: { a: 1 } })).toEqual({ ok: true });
    openPanel("board", "bottom");
    openChat({ text: "Draw the board", skills: ["penguin-plugin"] });
    openModelSetup();
    expect(useCurrentProject()?.role).toBe("owner");
    const unsubscribe = subscribeUserEvents(() => undefined);
    expect(typeof unsubscribe).toBe("function");
    expect(useFormatMoney()(1.5)).toBe("money 1.5");
    expect(await startDownload({ url: "/api/board.zip", name: "board.zip" })).toBe("download-1");
    await retryDownload("download-1");
    revealDownload("download-1");
    expect(calls).toEqual([
      ["apiFetch", "/api/board", { method: "POST", body: { a: 1 } }],
      ["openPanel", "board", "bottom", undefined],
      ["openChat", { text: "Draw the board", skills: ["penguin-plugin"] }],
      ["openModelSetup"],
      ["subscribeUserEvents", "function"],
      ["startDownload", { url: "/api/board.zip", name: "board.zip" }],
      ["retryDownload", "download-1"],
      ["revealDownload", "download-1"],
    ]);
    expect(new HostApiError(409, "busy", "x") instanceof ApiError).toBe(true);
    expect(toneInk.danger).toBe("d");
  });
});

describe("a plugin's string tables", () => {
  const zh = {
    title: "看板",
    count: (n: number) => `${n} 张卡片`,
    apiErrors: { board_full: "看板已满。" },
  };
  const en: typeof zh = {
    title: "Board",
    count: (n) => `${n} cards`,
    apiErrors: { board_full: "The board is full." },
  };
  const S = defineStrings({ zh, en });

  it("answers in the language on screen and follows a switch", () => {
    setWebLocale("zh");
    expect([S.title, S.count(2)]).toEqual(["看板", "2 张卡片"]);
    setWebLocale("en");
    expect(webLocale()).toBe("en");
    expect([S.title, S.count(2)]).toEqual(["Board", "2 cards"]);
  });

  it("brings the plugin's error codes, and nothing for a code no table carries", () => {
    setWebLocale("zh");
    expect(contributedErrorText("board_full")).toBe("看板已满。");
    setWebLocale("en");
    expect(contributedErrorText("board_full")).toBe("The board is full.");
    expect(contributedErrorText("no_such_code")).toBeUndefined();
  });
});

describe("the testing stand-in host", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("sends a plugin's request through fetch, and words the failure the server named", async () => {
    defineStrings({
      zh: { apiErrors: { board_locked: "看板已锁定。" } },
      en: { apiErrors: { board_locked: "The board is locked." } },
    });
    setWebLocale("en");
    const sent: Array<[string, RequestInit | undefined]> = [];
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      sent.push([url, init]);
      return url.startsWith("/api/board/cards")
        ? new Response(JSON.stringify({ cards: 2 }), { status: 200 })
        : new Response(JSON.stringify({ error: { code: "board_locked", message: "locked" } }), {
            status: 409,
          });
    });
    const record = provideTestHost();

    expect(await apiFetch("/api/board/cards", { query: { limit: 5, skip: undefined } })).toEqual({
      cards: 2,
    });
    const failed = await apiFetch("/api/board", { method: "POST", body: { a: 1 } }).catch(
      (err: unknown) => err,
    );
    expect(failed instanceof ApiError).toBe(true);
    expect(failed).toMatchObject({ status: 409, code: "board_locked" });
    expect(sent.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
      ["/api/board/cards?limit=5", "GET", undefined],
      ["/api/board", "POST", JSON.stringify({ a: 1 })],
    ]);

    toastApiError(failed);
    requestSettings({ section: "board" });
    openPanel("board");
    openChat({ text: "Draw the board" });
    expect(await startDownload({ url: "/api/board.zip", name: "board.zip" })).toBe("download-1");
    expect(record).toEqual({
      toasts: ["The board is locked."],
      settings: ["board"],
      panels: ["board"],
      downloads: [{ url: "/api/board.zip", name: "board.zip" }],
      chats: [{ text: "Draw the board" }],
      addresses: [],
      modelSetups: 0,
    });
    expect(toneInk.danger).toBe("tone-danger");
  });
});
