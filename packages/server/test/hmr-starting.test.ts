/**
 * What answers when there is no App: the entry's window before one exists, and the seam
 * finding no generation current. The seam's own case is pinned in hmr-http-seam.test.ts.
 *
 * A person who reloads the page while the server starts:
 * - Given a page is asked for, then the answer is a page, and the same 503 for whoever counts.
 * - Given the page stands, when the App answers, then the page asked for is opened, and not before.
 * - Given the app's stored look and language, then the page follows them; given none, the
 *   system's.
 * - Given the start takes long, then it says how long and what to do; given the server stops
 *   answering, then it says that instead, and still goes on by itself once the App is up.
 * - Given a proxy in front of the server says that it reaches nobody, then the page stays its own,
 *   also where it says so with the server's own 503.
 * - Given the address redirects, wherever to, then the App is up and the page asked for is opened.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { runInNewContext } from "node:vm";
import { noPlatformResponse, startingResponse } from "../src/hmr/starting.js";

describe("the answers with no App behind them", () => {
  it("asks for a retry while starting, because that window ends by itself", async () => {
    const res = startingResponse();
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBe("1");
    // Never cached: the next request has to reach the App, not this answer.
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.text()).toBe("penguin-server is starting");
  });

  it("gives a browser a page of its own, and everything else the words", async () => {
    const ask = (accept: string, method = "GET") =>
      startingResponse(new Request("http://127.0.0.1/chat/s1", { method, headers: { accept } }));
    const page = ask("text/html,application/xhtml+xml,*/*;q=0.8");
    expect([page.status, page.headers.get("retry-after")]).toEqual([503, "1"]);
    expect(page.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(page.headers.get("cache-control")).toBe("no-store");
    expect(await page.text()).toContain("Starting PenguinHarness…");
    for (const other of [ask("*/*"), ask("application/json"), ask("text/html", "POST")])
      expect(await other.text()).toBe("penguin-server is starting");
  });

  it("names the fault and promises no retry when no platform is running", async () => {
    const res = noPlatformResponse("the packaged platform failed to boot");
    expect(res.status).toBe(503);
    expect(res.headers.get("retry-after")).toBeNull();
    expect(await res.text()).toContain("the packaged platform failed to boot");
  });
});

/** The starting page as a browser runs it, with what the test decides: storage, system, server. */
async function openPage(o: {
  theme?: string;
  themeId?: string;
  textSize?: string;
  lang?: string;
  dark?: boolean;
  language?: string;
}) {
  const asked = new Request("http://127.0.0.1/chat/s1", { headers: { accept: "text/html" } });
  const html = await startingResponse(asked).text();
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1]!;
  const texts = new Map<string, { textContent: string; style: Record<string, string> }>();
  const element = (id: string) => {
    if (!html.includes(`id="${id}"`)) throw new Error(`no element ${id}`);
    if (!texts.has(id)) texts.set(id, { textContent: "", style: {} });
    return texts.get(id)!;
  };
  const classes = new Set<string>();
  const root = {
    lang: "",
    dataset: { theme: "modern", themeBase: "modern" } as Record<string, string>,
    style: {} as Record<string, string>,
    classList: {
      toggle: (name: string, on: boolean) => (on ? classes.add(name) : classes.delete(name)),
    },
  };
  const stored: Record<string, string | undefined> = {
    "penguin.theme": o.theme,
    "penguin.themeId": o.themeId,
    "penguin.textSize": o.textSize,
    "penguin.lang": o.lang,
  };
  const server = {
    answer: async (_?: RequestInit): Promise<Response> => startingResponse(asked),
  };
  const reload = vi.fn();
  runInNewContext(script, {
    Date,
    setInterval,
    setTimeout,
    localStorage: { getItem: (key: string) => stored[key] ?? null },
    matchMedia: () => ({ matches: o.dark === true, addEventListener: () => undefined }),
    navigator: { language: o.language ?? "en-US" },
    location: { href: "http://127.0.0.1/chat/s1", reload },
    fetch: (_: string, init?: RequestInit) => server.answer(init),
    document: {
      documentElement: root,
      getElementById: element,
      addEventListener: (_: string, ready: () => void) => ready(),
    },
  });
  return { said: (id: string) => element(id).textContent, root, classes, server, reload };
}

describe("the page while the server starts", () => {
  afterEach(() => vi.useRealTimers());

  it("opens the page that was asked for once the App answers, and not before", async () => {
    vi.useFakeTimers();
    const page = await openPage({});
    await vi.advanceTimersByTimeAsync(5_000);
    expect(page.reload).not.toHaveBeenCalled();
    page.server.answer = async () => new Response("<!doctype html>");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(page.reload).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it("stays while a proxy in front of the server reaches nobody", async () => {
    vi.useFakeTimers();
    const page = await openPage({});
    for (const status of [502, 504, 522]) {
      page.server.answer = async () => new Response("<h1>Bad gateway</h1>", { status });
      await vi.advanceTimersByTimeAsync(2_000);
    }
    expect(page.reload).not.toHaveBeenCalled();
    expect(page.said("heading")).toBe("PenguinHarness isn’t answering");
    page.server.answer = async () => new Response("<!doctype html>");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it.each([{}, { "retry-after": "1" }])(
    "takes a proxy's own 503 for neither the App's nor the starting one (%o)",
    async (headers) => {
      vi.useFakeTimers();
      const page = await openPage({});
      page.server.answer = async () => new Response("<h1>No server</h1>", { status: 503, headers });
      await vi.advanceTimersByTimeAsync(4_000);
      expect(page.reload).not.toHaveBeenCalled();
      expect(page.said("heading")).toBe("PenguinHarness isn’t answering");
    },
  );

  it("goes on when the App has no platform to run, which asks for no retry", async () => {
    vi.useFakeTimers();
    const page = await openPage({});
    page.server.answer = async () => noPlatformResponse("failed to boot");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it("goes on when the address redirects, without following it to another origin", async () => {
    vi.useFakeTimers();
    const page = await openPage({});
    // As a browser answers: unread, or refused for what it can't read across origins.
    page.server.answer = async (init) => {
      if (init?.redirect !== "manual") throw new TypeError("Failed to fetch");
      return Object.create(Response.prototype, {
        type: { value: "opaqueredirect" },
        status: { value: 0 },
        headers: { value: new Headers() },
      }) as Response;
    };
    await vi.advanceTimersByTimeAsync(1_000);
    expect(page.reload).toHaveBeenCalledOnce();
  });

  it("follows the app's look and language, or the system's", async () => {
    const chosen = await openPage({ theme: "light", lang: "zh", dark: true });
    expect([chosen.classes.has("dark"), chosen.root.lang]).toEqual([false, "zh-CN"]);
    expect(chosen.said("heading")).toBe("正在启动 PenguinHarness…");
    const system = await openPage({ theme: "system", dark: true, language: "zh-Hans-CN" });
    expect([system.classes.has("dark"), system.root.lang]).toEqual([true, "zh-CN"]);
    const english = await openPage({ theme: "dark", lang: "en", language: "zh-CN" });
    expect([english.classes.has("dark"), english.root.lang]).toEqual([true, "en"]);
  });

  it("wears the theme and the text size chosen in the app, and Frost for one it can't load", async () => {
    const console_ = await openPage({ themeId: "geek", textSize: "xl" });
    expect(console_.root.dataset).toEqual({ theme: "geek" });
    expect(console_.root.style.fontSize).toBe("20px");
    const own = await openPage({ themeId: "a-pack-of-mine" });
    expect(own.root.dataset).toEqual({ theme: "modern", themeBase: "modern" });
  });

  it("says how long it has taken while the server is too busy to answer", async () => {
    vi.useFakeTimers();
    const page = await openPage({});
    page.server.answer = () => new Promise(() => undefined);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(page.said("time")).toMatch(/^(19|20) s so far$/);
  });

  it("says how long it has taken and what to do, and what else when nothing answers", async () => {
    vi.useFakeTimers();
    const page = await openPage({});
    await vi.advanceTimersByTimeAsync(5_000);
    expect([page.said("time"), page.said("slow")]).toEqual(["", ""]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(page.said("time")).toMatch(/^3\d s so far$/);
    expect(page.said("slow")).toContain("quit PenguinHarness and open it again");
    page.server.answer = async () => Promise.reject(new TypeError("Failed to fetch"));
    await vi.advanceTimersByTimeAsync(4_000);
    expect(page.said("heading")).toBe("PenguinHarness isn’t answering");
    expect([page.said("time"), page.said("slow")]).toEqual(["", ""]);
    page.server.answer = async () => new Response("", { status: 401 });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(page.reload).toHaveBeenCalledOnce();
  });
});
