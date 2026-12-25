// @vitest-environment jsdom
/**
 * MessageStream hands the links in its Markdown the conversation's Workspace and file opener
 * (react-dom/server static markup; the one press below is driven in a live DOM). Static markup
 * carries no handlers, so replyLinkBehavior is wrapped rather than replaced: every call still
 * returns the real behaviour, and the test keeps what the link adapter spread onto each rendered
 * anchor in order to click it.
 * Under the App's page table, one reply's links each go where they name (a live DOM):
 * - Given a link to a workbench page (`/app/<project>/<agent>/<workbench>/<tab>?at=…`), a click
 *   navigates the Router there in place, query kept.
 * - Given a link to a Workspace file, the click opens it in the Files panel.
 * - Given an absolute path outside the Workspace, the click goes nowhere.
 * - Given an https link, it keeps its new tab.
 * An interrupted run's marker names its cause:
 * - Given a run the server's shutdown stopped, it says that PenguinHarness was closed or
 *   restarted, apart from a user's stop.
 * - Given a cause this build does not know (a newer server's), the raw code never shows: the marker
 *   keeps its free-text detail, and is bare without one.
 *
 * It also draws a run-ending LLM failure as its error line. The line a run ended on — that line,
 * the marker of a run the user stopped, or a retry ladder that gave up — offers Retry while it is
 * the stream's last item and no Task runs.
 *
 * A model request that failed in Standard mode, where running groups list their steps:
 * - Given each state of a retry ladder (waiting, going out, sent, given up) and a fatal error,
 *   it is one notice line with its presses after it — Retry now and Stop retrying for as long as
 *   the ladder goes on, Retry on the last line, and Details on every one — and no "?" anywhere;
 *   the provider's own words are not on the line.
 * - Given a ladder's countdown whose seconds read like its attempt, only the seconds count.
 * - Given a retry ladder that has not given up, it sits inside the Running work group rather than
 *   splitting thinking and tool steps into separate groups, and folds away with the group once the
 *   turn finishes; a ladder that gave up sits outside the settled group as the turn's last line.
 * - Given Details pressed, the page is handed the failure: the provider's words, the attempts so
 *   far and the model the request went to, and the press that helps with it.
 * - Given a failure something else than a retry solves, that press comes first and asks the page
 *   for it, for the model the request went to; it goes with Retry once more follows.
 *
 * Older history above the transcript:
 * - Given the previous window failed to load, the top says so on a notice line with a Retry, the
 *   error in it.
 * - Given the window is being loaded again, the failure and its Retry are gone (the transfer
 *   line takes the row; its own words are history-loading's).
 * - Given a Retry pressed while no load can start (the stream is rebuilding after a reconnect, so
 *   the failure stays as it was), Retry must not stay disabled: the next press asks again.
 * - Given the page holds as much history as it loads by itself (`held`), the top offers Load
 *   earlier, a press asks for the previous window, and scrolling to the top asks for nothing;
 *   while not held, scrolling to the top asks by itself and no Load earlier shows.
 *
 * What a prompt carried is drawn as one message, the way the composer showed it:
 * - Given a prompt's text and the image items right behind it, the images sit above the text in
 *   the same message (one outline anchor), not as messages of their own.
 * - Given a prompt with no text, its images make one message.
 * - Given files attached to a prompt, each file is named in its own tile above the text.
 * - Given a prompt that follows a reply, its images do not join the earlier prompt.
 *
 * A reply's form shows what answered it:
 * - Given the form as the open question, it takes input and starts at its defaults.
 * - Given the person's message with the filled text after it, the form is read-only and shows
 *   those answers.
 * - Given the same transcript read back from history after a reload, under the other interface
 *   language, it shows the same answers.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  Activity,
  act,
  createElement,
  useState,
  type ComponentProps,
  type MouseEvent,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, useLocation } from "react-router";
import { MessageStream } from "@prismshadow/penguin-library-session/web/chat/message-stream";
import type {
  OlderHistoryControls,
  StreamRenderContext,
} from "@prismshadow/penguin-library-session/web/chat/message-stream";

import {
  type A2uiActions,
  type ChatItem,
  type LinkBehavior,
  PagesContext,
  READER_JUMP,
  S,
  setActiveStrings,
  zh,
  en,
  LocaleProvider,
  ThemeProvider,
} from "@prismshadow/penguin-web/internal";
import { button, click, mount, unmountAll } from "@prismshadow/penguin-web/test-helpers/dom";
import { stubLocalStorage } from "@prismshadow/penguin-web/test-helpers/storage";

/** The behaviour each rendered link received, by the href it was sorted from. */
const rendered = vi.hoisted(() => new Map<string | undefined, LinkBehavior>());

vi.mock("@prismshadow/penguin-web/test/reply-link", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@prismshadow/penguin-web/test/reply-link")>();
  return {
    ...actual,
    replyLinkBehavior: (...args: Parameters<typeof actual.replyLinkBehavior>) => {
      const behavior = actual.replyLinkBehavior(...args);
      rendered.set(args[0], behavior);
      return behavior;
    },
  };
});

const WS = "/home/user/workspaces/tmp-1";

/** The stream under a Router: the links inside navigate through the Router's own history. */
const RouterStream = (props: ComponentProps<typeof MessageStream>) =>
  createElement(MemoryRouter, { initialEntries: ["/"] }, createElement(MessageStream, props));

/** All rendered <a ...> opening tags. */
const anchors = (html: string) => html.match(/<a\b[^>]*>/g) ?? [];
/** The names of every rendered button: its label, or its words with the tags dropped. */
const pressNames = (html: string) =>
  [...html.matchAll(/<button\b([^>]*)>(.*?)<\/button>/g)].map(
    (m) => /aria-label="([^"]*)"/.exec(m[1]!)?.[1] ?? m[2]!.replace(/<[^>]*>/g, ""),
  );

describe("MessageStream links", () => {
  it("a reply's link to a Workspace file renders without a target, and its click opens the file", () => {
    const onOpenFile = vi.fn();
    const ctx: StreamRenderContext = {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
      workspace: WS,
      onOpenFile,
    };
    const html = renderToStaticMarkup(
      createElement(RouterStream, {
        items: [
          {
            kind: "assistant_text",
            id: 1,
            text: `[a](a.html) and [b](${WS}/out/b.html)`,
            streaming: false,
          },
        ],
        version: 1,
        ctx,
        // Every stream belongs to a conversation with a composer to stage an excerpt in.
        onAddExcerpt: () => {},
      }),
    );
    const tags = anchors(html);
    expect(tags).toHaveLength(2);
    for (const tag of tags) expect(tag).not.toContain("target=");
    // The absolute href resolves only because the stream passed its Workspace along.
    for (const [href, path] of [
      ["a.html", "a.html"],
      [`${WS}/out/b.html`, "out/b.html"],
    ] as const) {
      const preventDefault = vi.fn();
      onOpenFile.mockClear();
      rendered.get(href)!.onClick!({ preventDefault } as unknown as MouseEvent<HTMLAnchorElement>);
      expect(preventDefault).toHaveBeenCalledOnce();
      expect(onOpenFile).toHaveBeenCalledExactlyOnceWith(path);
    }
  });
});

describe("MessageStream links under the page table", () => {
  /** A page as the table holds it; the stream only reads its path and frame. */
  const page = (path: string) => ({
    id: path,
    key: path,
    path,
    frame: "shell" as const,
    nav: "none" as const,
    admin: false,
    released: true,
    order: 0,
    Component: () => null,
  });
  // The shapes the App's modules declare: home's catch-all, conversations and a workbench's pages.
  const table = {
    pages: [
      "*",
      "/chat/:sessionId?",
      "/app/:projectId/:agentId/:workbenchId",
      "/app/:projectId/:agentId/:workbenchId/:tabKey",
    ].map(page),
    pending: false,
    quickStarts: [],
    refresh: async () => null,
  };

  it("a workbench link navigates in place with its query; files, outside paths and https keep their own ways", async () => {
    const TASK = "/app/proj-1/agent-1/llamaboard/main?at=%2Ftasks%2Frun-7";
    const seen: string[] = [];
    const LocationSpy = () => {
      const { pathname, search } = useLocation();
      seen.push(pathname + search);
      return null;
    };
    const onOpenFile = vi.fn();
    await mount(
      createElement(
        PagesContext.Provider,
        { value: table },
        createElement(
          MemoryRouter,
          { initialEntries: ["/chat/s-1"] },
          createElement(LocationSpy),
          createElement(MessageStream, {
            items: [
              {
                kind: "assistant_text",
                id: 1,
                text: `[task](${TASK}) [file](out/a.html) [hosts](/etc/hosts) [docs](https://example.com/docs)`,
                streaming: false,
              },
            ],
            version: 1,
            ctx: {
              pendingApprovals: new Map(),
              onApprove: async () => {},
              origin: [],
              taskRunning: false,
              workspace: WS,
              onOpenFile,
            },
            onAddExcerpt: () => {},
          }),
        ),
      ),
    );
    const link = (name: string) =>
      [...document.querySelectorAll("a")].find((a) => a.textContent === name)!;
    // What the page was left to do with each click once every handler ran.
    let prevented: boolean | null = null;
    const record = (event: Event) => (prevented = event.defaultPrevented);
    document.addEventListener("click", record);
    try {
      await click(link("hosts"));
      expect(prevented).toBe(true);
      expect(seen.at(-1)).toBe("/chat/s-1");

      await click(link("file"));
      expect(prevented).toBe(true);
      expect(onOpenFile).toHaveBeenCalledExactlyOnceWith("out/a.html");

      expect(link("docs").getAttribute("target")).toBe("_blank");

      expect(link("task").getAttribute("target")).toBeNull();
      await click(link("task"));
      expect(prevented).toBe(true);
      expect(seen.at(-1)).toBe(TASK);
      expect(onOpenFile).toHaveBeenCalledOnce();
    } finally {
      document.removeEventListener("click", record);
      await unmountAll();
    }
  });
});

describe("MessageStream error banner", () => {
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
  };
  const banner = (errorCode: string) =>
    renderToStaticMarkup(
      createElement(RouterStream, {
        items: [{ kind: "llm_error", id: 1, errorCode, errorMessage: "400 Bad Request" }],
        version: 1,
        ctx,
        onAddExcerpt: () => {},
      }),
    );

  const stream = (items: ChatItem[], taskRunning = false) =>
    renderToStaticMarkup(
      createElement(RouterStream, {
        items,
        version: 1,
        ctx: { ...ctx, taskRunning, onRetry: async () => {} },
        onAddExcerpt: () => {},
      }),
    );
  /** Whether a Retry is there to press, not held. */
  const offersRetry = (html: string) =>
    pressNames(html.replace(/<button\b[^>]*\bdisabled=""[^>]*>.*?<\/button>/g, "")).includes(
      S.chat.retryRun,
    );
  // A Retry run's reply lands right after the line: the held input has been sent again.
  const reply: ChatItem = { kind: "assistant_text", id: 2, text: "Done.", streaming: false };
  const gaveUp: ChatItem = {
    kind: "reconnect",
    id: 1,
    status: "retryable",
    attempt: 6,
    retrying: false,
    gaveUp: true,
    errorCode: "network",
    errorMessage: "503 upstream overloaded",
  };

  it.each<[string, ChatItem]>([
    ["a failed run's banner", { kind: "llm_error", id: 1, errorMessage: "400 Bad Request" }],
    ["a stopped run's marker", { kind: "abort", id: 1, errorCode: "user_abort" }],
    ["a retry ladder that gave up", gaveUp],
  ])("%s offers Retry as the last line while no Task runs, and not otherwise", (_, ended) => {
    expect(offersRetry(stream([ended]))).toBe(true);
    expect(offersRetry(stream([ended, reply]))).toBe(false);
    expect(offersRetry(stream([ended], true))).toBe(false);
  });

  it("a failed run's presses stand with its line, held until the run is over", () => {
    const failed: ChatItem = { kind: "llm_error", id: 1, errorCode: "auth", errorMessage: "401" };
    const names = [S.chat.failure.fix.key, S.chat.retryRun, S.chat.failureReport.open];
    const show = (item: ChatItem, taskRunning: boolean) =>
      renderToStaticMarkup(
        createElement(RouterStream, {
          items: [item],
          version: 1,
          ctx: {
            ...ctx,
            taskRunning,
            onRetry: async () => {},
            onShowFailure: () => {},
            onFixRequest: () => {},
          },
          onAddExcerpt: () => {},
        }),
      );
    const [running, over] = [show(failed, true), show(failed, false)];
    expect(pressNames(running)).toEqual(names);
    expect(running.match(/<button\b[^>]*\bdisabled=""/g)).toHaveLength(2);
    expect(pressNames(over)).toEqual(names);
    expect(over).not.toMatch(/<button\b[^>]*\bdisabled=""/);
    // A Retry that was sent takes them away.
    const again = { ...failed, sentAgainAtMs: 1 } as ChatItem;
    expect(pressNames(show(again, true))).toEqual([S.chat.failureReport.open]);
  });

  const t = S.chat.requestRetry;
  const ladder = (over: Partial<Extract<ChatItem, { kind: "reconnect" }>>): ChatItem => ({
    ...(gaveUp as Extract<ChatItem, { kind: "reconnect" }>),
    attempt: 2,
    gaveUp: false,
    ...over,
  });
  const failuresStream = (items: ChatItem[], taskRunning = true) => {
    stubLocalStorage().setItem("penguin.activityDisplayMode", "standard");
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener() {},
      removeEventListener() {},
    }));
    const transcript = createElement(RouterStream, {
      items,
      version: 1,
      ctx: {
        ...ctx,
        taskRunning,
        onRetry: async () => {},
        onRetryNow: () => {},
        onGiveUp: () => {},
        onShowFailure: () => {},
      },
      onAddExcerpt: () => {},
    });
    return createElement(ThemeProvider, null, transcript);
  };
  const failures = (items: ChatItem[], taskRunning = true) =>
    renderToStaticMarkup(failuresStream(items, taskRunning));
  afterEach(() => vi.unstubAllGlobals());
  const groupHeaders = (html: string) => html.match(/data-group-header\b/g)?.length ?? 0;

  it.each<[string, ChatItem, boolean, string[]]>([
    [
      "a ladder waiting for its next attempt",
      ladder({ plannedDelayMs: 30_000, arrivedAtMs: Date.now() }),
      true,
      [S.chat.workRunning, t.retryNow, t.stop, S.chat.failureReport.open],
    ],
    [
      "a ladder sending its next attempt",
      ladder({}),
      true,
      [S.chat.workRunning, t.retryNow, t.stop, S.chat.failureReport.open],
    ],
    [
      "a ladder whose attempt went out",
      ladder({ retrying: true }),
      true,
      [S.chat.workRunning, t.retryNow, t.stop, S.chat.failureReport.open],
    ],
    ["a ladder that gave up", gaveUp, false, [S.chat.retryRun, S.chat.failureReport.open]],
    [
      "a fatal error",
      { kind: "llm_error", id: 1, errorCode: "auth", errorMessage: "401 invalid x-api-key" },
      false,
      [S.chat.retryRun, S.chat.failureReport.open],
    ],
  ])(
    "%s is one notice line with its presses and Details, no ?, and no provider words",
    (_, item, taskRunning, presses) => {
      const html = failures([item], taskRunning);
      expect(pressNames(html)).toEqual(presses);
      expect(html).not.toContain("upstream overloaded");
      expect(html).not.toContain("invalid x-api-key");
    },
  );

  it("counts the seconds alone where the attempt reads the same", () => {
    const html = failures([ladder({ plannedDelayMs: 3_000, arrivedAtMs: Date.now() })]);
    const line = /data-retry-countdown=""[^>]*>(.*?)<\/span>/.exec(html)![1]!;
    const [before] = line.split("<");
    expect(before).toContain("第 3 次");
    expect(before).toContain("将在");
  });

  it("keeps an in-turn retry inside the single Running group instead of splitting it, and folds it away when done", () => {
    const step1: ChatItem = {
      kind: "thinking",
      id: 10,
      thinking: "First thought",
      streaming: false,
    };
    const retried = ladder({ id: 11, retrying: true });
    const step2: ChatItem = {
      kind: "thinking",
      id: 12,
      thinking: "Second thought",
      streaming: false,
    };
    const runningHtml = failures([step1, retried, step2], true);
    expect(groupHeaders(runningHtml)).toBe(1);
    const record = t.retried("模型服务暂时出了问题", 3);
    expect(runningHtml).toContain(record);

    const settledHtml = failures([step1, retried, step2, reply], false);
    expect(groupHeaders(settledHtml)).toBe(1);
    expect(pressNames(settledHtml)).toEqual([S.chat.workDone]);
    expect(settledHtml).not.toContain(record);

    // A ladder that gave up stays outside the settled group as the turn's last line.
    const endedHtml = failures([step1, gaveUp], false);
    expect(groupHeaders(endedHtml)).toBe(1);
    // A group of thinking alone is named for what it did, not as the run's state.
    expect(pressNames(endedHtml)).toEqual([
      S.chat.workThought,
      S.chat.retryRun,
      S.chat.failureReport.open,
    ]);
  });

  it("Details hands the page the failure: the provider's words, the attempts and the model", async () => {
    const onShowFailure = vi.fn();
    await mount(
      createElement(RouterStream, {
        items: [{ ...gaveUp, model: { provider: "custom", modelId: "claude-4-8" } } as ChatItem],
        version: 1,
        ctx: { ...ctx, onRetry: async () => {}, onShowFailure },
        onAddExcerpt: () => {},
      }),
    );
    await click(button(S.chat.failureReport.open));
    expect(onShowFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        phase: "gaveUp",
        attempt: 6,
        errorCode: "network",
        message: "503 upstream overloaded",
        model: { provider: "custom", modelId: "claude-4-8" },
      }),
      expect.objectContaining({ label: S.chat.retryRun }),
    );
    await unmountAll();
  });

  it("leads with what solves the failure, on the line and in its details", async () => {
    const model = { provider: "deepseek", modelId: "deepseek-chat" };
    const refused: ChatItem = {
      kind: "llm_error",
      id: 1,
      errorCode: "auth",
      errorMessage: "401 invalid api key",
      model,
    };
    const onFixRequest = vi.fn();
    const onShowFailure = vi.fn();
    const show = (items: ChatItem[]) =>
      createElement(RouterStream, {
        items,
        version: items.length,
        ctx: { ...ctx, onRetry: async () => {}, onShowFailure, onFixRequest },
        onAddExcerpt: () => {},
      });
    const changeKey = S.chat.failure.fix.key;
    expect(pressNames(renderToStaticMarkup(show([refused])))).toEqual([
      changeKey,
      S.chat.retryRun,
      S.chat.failureReport.open,
    ]);
    const older = renderToStaticMarkup(show([refused, reply]));
    expect(pressNames(older)).not.toContain(changeKey);
    expect(older).toContain(S.chat.failure.what.key("DeepSeek", model.modelId));
    expect(older).not.toContain(S.chat.failure.todo.key);

    await mount(show([refused]));
    await click(button(changeKey));
    expect(onFixRequest).toHaveBeenCalledExactlyOnceWith("key", model);
    await click(button(S.chat.failureReport.open));
    const [, press] = onShowFailure.mock.calls[0]!;
    expect(press.label).toBe(changeKey);
    press.onClick();
    expect(onFixRequest).toHaveBeenCalledTimes(2);
    await unmountAll();
  });

  it("offers the retry once another model was chosen, over the compaction it took", async () => {
    const from = { provider: "deepseek", modelId: "deepseek-chat" };
    const to = { provider: "anthropic", modelId: "claude-haiku" };
    const failed: ChatItem = {
      kind: "llm_error",
      id: 1,
      errorCode: "denied",
      errorMessage: "404 The model does not exist",
      model: from,
    };
    const compaction: ChatItem = {
      kind: "compaction",
      id: 2,
      reason: "manual",
      mode: "summarize",
      running: false,
      status: "completed",
    };
    const change: ChatItem = { kind: "model_change", id: 3, from, to };
    const onRetry = vi.fn(async () => {});
    const onShowFailure = vi.fn();
    const show = (items: ChatItem[], taskRunning = false) =>
      createElement(RouterStream, {
        items,
        version: items.length,
        ctx: { ...ctx, taskRunning, onRetry, onShowFailure, onFixRequest: () => {} },
        onAddExcerpt: () => {},
      });
    const html = renderToStaticMarkup(show([failed, compaction, change]));
    expect(html).toContain(S.chat.failure.switched(to.modelId));
    expect(html).not.toContain(S.chat.failure.todo.model);
    expect(html).not.toContain(S.chat.failure.fix.model);
    // While the conversation is made ready for the new model, and once the message went to it,
    // there is nothing to retry.
    for (const over of [
      show([failed, { ...compaction, running: true }], true),
      show([failed, compaction, change, reply]),
    ])
      expect(pressNames(renderToStaticMarkup(over))).not.toContain(S.chat.retryRun);

    await mount(show([failed, compaction, change]));
    await click(button(S.chat.retryRun));
    expect(onRetry).toHaveBeenCalledOnce();
    await click(button(S.chat.failureReport.open));
    expect(onShowFailure).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ switchedTo: to }),
      expect.objectContaining({ label: S.chat.retryRun }),
    );
    await unmountAll();
  });

  it("keeps the room of the longest sentence a ladder has had", async () => {
    const at = (attempt: number, errorMessage: string, plannedDelayMs: number) =>
      failuresStream([ladder({ attempt, errorMessage, plannedDelayMs, arrivedAtMs: Date.now() })]);
    const room = () => document.querySelector("[data-room]")!.getAttribute("data-room")!;
    const { rerender } = await mount(at(4, "429 Too many requests (Retry-After: 9 s)", 9_000));
    const asked = room();
    expect(asked).toContain(S.chat.failure.asksToWait(9));
    // The ladder's own wait is longer now, so the provider's is not named any more.
    await rerender(at(5, "429 Too many requests (Retry-After: 9 s)", 16_000));
    expect(document.body.textContent).not.toContain(S.chat.failure.asksToWait(9));
    expect(room()).toBe(asked);
    await unmountAll();
  });

  it("counts the seconds of a wait without reading them out", () => {
    const html = failures([ladder({ plannedDelayMs: 9_000, arrivedAtMs: Date.now() })]);
    const page = document.createElement("div");
    page.innerHTML = html;
    const seconds = page.querySelector("[data-retry-countdown]")!;
    expect(seconds.textContent).toMatch(/\d/);
    expect(seconds.closest("[aria-live], [role=status]")!.getAttribute("aria-live")).toBe("off");
    expect(seconds.parentElement!.closest("[role=status]")).not.toBeNull();
  });
});

describe("an interrupted run's marker", () => {
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: true,
  };
  const marker = (errorCode: string, errorMessage?: string) =>
    renderToStaticMarkup(
      createElement(RouterStream, {
        items: [{ kind: "abort", id: 1, errorCode, ...(errorMessage ? { errorMessage } : {}) }],
        version: 1,
        ctx,
        onAddExcerpt: () => {},
      }),
    );
  afterEach(() => setActiveStrings(zh));

  it.each([
    [zh, "已中断：PenguinHarness 关闭或重启了", "已中断：你停止了这次运行"],
    [
      en,
      "Interrupted: PenguinHarness was closed or restarted",
      "Interrupted: you stopped this run",
    ],
  ])("names a server shutdown as a restart, apart from a user's stop", (dict, shutdown, stop) => {
    setActiveStrings(dict);
    expect(marker("server_shutdown")).toContain(shutdown);
    expect(marker("user_abort")).toContain(stop);
  });

  it.each([
    [zh, "已中断"],
    [en, "Interrupted"],
  ])("never shows a cause it does not know, keeping only its free-text detail", (dict, bare) => {
    setActiveStrings(dict);
    const html = marker("a_cause_from_a_newer_server");
    expect(html).toContain(bare);
    expect(html).not.toContain("a_cause_from_a_newer_server");
    expect(html).not.toContain(`${bare}：`);
    expect(html).not.toContain(`${bare}:`);
    const detailed = marker("a_cause_from_a_newer_server", "the plan ran out of credit");
    expect(detailed).toContain("the plan ran out of credit");
    expect(detailed).not.toContain("a_cause_from_a_newer_server");
  });
});

describe("MessageStream session links", () => {
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
  };

  it("a session id in a user message navigates through the Router in place", async () => {
    const SID = "session-2026-11-25-10-00-00-4a5b6c7d";
    const seen: string[] = [];
    const LocationSpy = () => {
      const { pathname } = useLocation();
      seen.push(pathname);
      return null;
    };
    await mount(
      createElement(
        LocaleProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: ["/"] },
          createElement(LocationSpy),
          createElement(MessageStream, {
            items: [{ kind: "user_text", id: 1, text: `open ${SID} later` } as ChatItem],
            version: 1,
            ctx,
            onAddExcerpt: () => {},
          }),
        ),
      ),
    );
    const link = document.querySelector(`a[href="/chat/${SID}"]`);
    expect(link).not.toBeNull();
    await click(link as HTMLElement);
    expect(seen).toContain(`/chat/${SID}`);
    await unmountAll();
  });
});

describe("MessageStream older history", () => {
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
  };
  const reply: ChatItem = { kind: "assistant_text", id: 1, text: "Done.", streaming: false };
  const top = (over: Partial<OlderHistoryControls>) =>
    renderToStaticMarkup(
      createElement(RouterStream, {
        items: [reply],
        version: 1,
        ctx,
        onAddExcerpt: () => {},
        older: {
          hasMore: true,
          loading: false,
          error: null,
          prependedCount: 0,
          onLoad: () => {},
          ...over,
        },
      }),
    );

  it("a window that failed to load is said at the top on a notice line with a Retry, its error in it", () => {
    const html = top({ error: "socket closed: ECONNRESET" });
    expect(html).toContain(S.chat.loadEarlierFailed("socket closed: ECONNRESET"));
    expect(pressNames(html)).toEqual([S.common.retry]);
  });

  it("while the window loads again, the failure and its Retry are gone", () => {
    const html = top({ loading: true, error: "socket closed: ECONNRESET" });
    expect(html).not.toContain("ECONNRESET");
    expect(pressNames(html)).not.toContain(S.common.retry);
  });

  it("a Retry that started no load stays pressable, and the next press asks again", async () => {
    // A press that starts nothing: the failure, and so the row's state, stay as they were.
    const onLoad = vi.fn();
    await mount(
      createElement(RouterStream, {
        items: [reply],
        version: 1,
        ctx,
        onAddExcerpt: () => {},
        older: { hasMore: true, loading: false, error: "socket closed", prependedCount: 0, onLoad },
      }),
    );
    await click(button(S.common.retry));
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(button(S.common.retry).disabled).toBe(false);
    await click(button(S.common.retry));
    expect(onLoad).toHaveBeenCalledTimes(2);
    await unmountAll();
  });

  const scrolledToTop = async (held: boolean) => {
    const onLoad = vi.fn();
    await mount(
      createElement(RouterStream, {
        items: [reply],
        version: 1,
        ctx,
        onAddExcerpt: () => {},
        findRegion: "main",
        older: { hasMore: true, loading: false, error: null, prependedCount: 1, onLoad, held },
      }),
    );
    const region = document.querySelector<HTMLElement>('[data-find-region="main"]')!;
    region.scrollTop = 0;
    await act(async () => {
      region.dispatchEvent(new Event("scroll"));
    });
    return onLoad;
  };

  it("stands a first part that older messages join at the window's foot, and leaves it there", async () => {
    const stream = (hasMore: boolean, read = true) =>
      createElement(Activity, {
        mode: read ? "visible" : "hidden",
        children: createElement(RouterStream, {
          items: read ? [reply] : [],
          version: read ? 1 : 0,
          ctx,
          onAddExcerpt: () => {},
          findRegion: "main",
          older: { hasMore, loading: hasMore, error: null, prependedCount: 0, onLoad: () => {} },
        }),
      });
    const atFoot = () =>
      document.querySelector('[data-find-region="main"]')!.classList.contains("content-end-safe");
    // The page draws the transcript, unseen, before it is read.
    const page = await mount(stream(false, false));
    await page.rerender(stream(true));
    expect(atFoot()).toBe(true);
    await page.rerender(stream(false));
    expect(atFoot()).toBe(true);
    await unmountAll();
    await mount(stream(false));
    expect(atFoot()).toBe(false);
    await unmountAll();
  });

  it("held: the top offers Load earlier, its press asks for the previous window, and scrolling up asks nothing", async () => {
    expect(pressNames(top({ held: true }))).toEqual([S.chat.loadEarlier]);
    const onLoad = await scrolledToTop(true);
    expect(onLoad).not.toHaveBeenCalled();
    await click(button(S.chat.loadEarlier));
    expect(onLoad).toHaveBeenCalledTimes(1);
    await unmountAll();
  });

  it("not held: scrolling to the top asks by itself, and there is no Load earlier", async () => {
    expect(pressNames(top({ held: false }))).toEqual([]);
    const onLoad = await scrolledToTop(false);
    expect(onLoad).toHaveBeenCalledTimes(1);
    await unmountAll();
  });
});

describe("MessageStream prompts with attachments", () => {
  const ctx: StreamRenderContext = {
    pendingApprovals: new Map(),
    onApprove: async () => {},
    origin: [],
    taskRunning: false,
  };
  // A message the person sent carries its time in the reader's locale.
  beforeEach(() => {
    stubLocalStorage().setItem("penguin.lang", "en");
  });
  afterEach(() => {
    setActiveStrings(zh);
    vi.unstubAllGlobals();
  });
  const stream = (items: ChatItem[]) =>
    renderToStaticMarkup(
      createElement(
        LocaleProvider,
        null,
        createElement(RouterStream, { items, version: 1, ctx, onAddExcerpt: () => {} }),
      ),
    );
  const anchorCount = (html: string) => html.match(/data-outline-anchor=/g)?.length ?? 0;
  const imageCount = (html: string) => html.match(/<img\b/g)?.length ?? 0;
  const image = (id: number, imageUrl: string): ChatItem => ({ kind: "user_image", id, imageUrl });
  const DIR = "/home/u/.penguin/data/p1/agents/a1/scratchpad/s1";

  it("a prompt's text and the images behind it are one message, images above the text", () => {
    const html = stream([
      { kind: "user_text", id: 1, text: "Why is this red?" },
      image(2, "data:image/png;base64,AAAA"),
      image(3, "data:image/png;base64,BBBB"),
    ]);
    expect(anchorCount(html)).toBe(1);
    expect(imageCount(html)).toBe(2);
    expect(html.indexOf("BBBB")).toBeLessThan(html.indexOf("Why is this red?"));
  });

  it("a prompt's Markdown is shown as typed, not rendered", () => {
    const text = "# Plan\n* **not bold** and `not code`\n2*3*4 in C:\\temp\\*.txt";
    const html = stream([{ kind: "user_text", id: 1, text }]);
    expect(html).toContain("# Plan\n* **not bold** and `not code`\n2*3*4 in C:\\temp\\*.txt");
    expect(html).not.toMatch(/<(h1|strong|code|em|li)\b/);
  });

  it("a prompt with only images is one message", () => {
    const html = stream([
      image(1, "data:image/png;base64,AAAA"),
      image(2, "data:image/png;base64,BBBB"),
    ]);
    expect(anchorCount(html)).toBe(1);
    expect(imageCount(html)).toBe(2);
  });

  it("each attached file is named above the text", () => {
    const html = stream([
      {
        kind: "user_text",
        id: 1,
        text: `Review these\n\n[attached file: ${DIR}/report.pdf]\n[attached file: ${DIR}/rows.csv]`,
      },
    ]);
    for (const name of ["report.pdf", "rows.csv"]) {
      expect(html).toContain(`>${name}</span>`);
      expect(html.indexOf(name)).toBeLessThan(html.indexOf("Review these"));
    }
    expect(html).not.toContain(DIR);
  });

  it("images after a reply belong to the next prompt, not the one before", () => {
    const html = stream([
      { kind: "user_text", id: 1, text: "First" },
      { kind: "assistant_text", id: 2, text: "Answer.", streaming: false },
      image(3, "data:image/png;base64,AAAA"),
    ]);
    expect(anchorCount(html)).toBe(2);
    expect(html.indexOf("AAAA")).toBeGreaterThan(html.indexOf("Answer."));
  });
});

describe("MessageStream answered A2UI blocks", () => {
  const FORM = {
    type: "form",
    title: "Deployment",
    fields: [
      { id: "service", label: "Service name", kind: "text", required: true },
      {
        id: "replicas",
        label: "Replicas",
        kind: "number",
        min: 1,
        max: 10,
        unit: "pods",
        default: 2,
      },
      { id: "notify", label: "Notify me", kind: "switch", default: true },
    ],
  };
  const question = `Give the details in one go:\n\n\`\`\`a2ui\n${JSON.stringify(FORM)}\n\`\`\``;
  // What the form's fill button put in the composer, as the person sent it.
  const answer = "Service name: billing-api\nReplicas: 5 pods\nNotify me: No";
  afterEach(() => {
    setActiveStrings(zh);
    vi.unstubAllGlobals();
  });
  /** The stream as the chat page draws it, in the interface language `lang`. */
  const stream = (items: ChatItem[], lang: A2uiActions["lang"] = "en") => {
    stubLocalStorage().setItem("penguin.lang", lang);
    return renderToStaticMarkup(
      createElement(
        LocaleProvider,
        null,
        createElement(RouterStream, {
          items,
          version: 1,
          ctx: {
            pendingApprovals: new Map(),
            onApprove: async () => {},
            origin: [],
            taskRunning: false,
            a2uiActions: { interactive: true, fill: () => {}, lang },
          },
          onAddExcerpt: () => {},
        }),
      ),
    );
  };
  /** The opening tags of `name` carrying every one of `attrs`. */
  const tags = (html: string, name: string, ...attrs: string[]) =>
    (html.match(new RegExp(`<${name}\\b[^>]*>`, "g")) ?? []).filter((tag) =>
      attrs.every((attr) => tag.includes(attr)),
    );
  /** The number a person sees; the field keeps a hidden input beside it for the form. */
  const NUMBER = 'inputMode="numeric"';
  const transcript = (first: number): ChatItem[] => [
    { kind: "user_text", id: first, text: "Deploy the billing service" },
    { kind: "assistant_text", id: first + 1, text: question, streaming: false },
    { kind: "user_text", id: first + 2, text: answer },
  ];

  it("the open question takes input and starts at its defaults", () => {
    const html = stream(transcript(1).slice(0, 2));
    expect(tags(html, "button", 'type="submit"')).toHaveLength(1);
    expect(tags(html, "input", NUMBER, 'value="2"')).toHaveLength(1);
    expect(tags(html, "span", 'role="switch"', 'aria-checked="true"')).toHaveLength(1);
  });

  it("once answered, the form is read-only and shows the answers that were sent", () => {
    const html = stream(transcript(1));
    expect(tags(html, "button", 'type="submit"')).toHaveLength(0);
    expect(tags(html, "input", 'value="billing-api"', 'disabled=""')).toHaveLength(1);
    expect(tags(html, "input", NUMBER, 'value="5"')).toHaveLength(1);
    expect(tags(html, "input", 'value="2"')).toHaveLength(0);
    expect(tags(html, "span", 'role="switch"', 'aria-checked="false"')).toHaveLength(1);
  });

  it("after a reload, read back from history under the other language, shows the same answers", () => {
    // History windows arrive as new items with their own ids; the interface is in Chinese now.
    const html = stream(transcript(-40), "zh");
    expect(tags(html, "input", 'value="billing-api"', 'disabled=""')).toHaveLength(1);
    expect(tags(html, "input", NUMBER, 'value="5"')).toHaveLength(1);
    expect(tags(html, "span", 'role="switch"', 'aria-checked="false"')).toHaveLength(1);
  });
});

describe("MessageStream Activity reveal follow", () => {
  it("lands at the bottom without the jump button when revealed from <Activity mode='hidden'> after prior input", async () => {
    const scrollElRef = { current: null as HTMLDivElement | null };
    const items: ChatItem[] = [
      { kind: "user_text", id: 1, text: "First prompt" },
      { kind: "assistant_text", id: 2, text: "Final reply at the bottom", streaming: false },
    ];
    const ctx: StreamRenderContext = {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
    };
    let setMode: ((mode: "visible" | "hidden") => void) | null = null;
    function Harness() {
      const [mode, update] = useState<"visible" | "hidden">("visible");
      setMode = update;
      return createElement(
        LocaleProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: ["/chat/s-1"] },
          createElement(Activity, {
            mode,
            children: createElement(MessageStream, {
              items,
              version: 1,
              ctx,
              scrollElRef,
              onAddExcerpt: () => {},
            }),
          }),
        ),
      );
    }
    await mount(createElement(Harness));
    try {
      const el = scrollElRef.current!;
      let scrollHeight = 2000;
      let clientHeight = 460;
      let top = 0;
      let reads = 0;
      Object.defineProperties(el, {
        scrollHeight: { configurable: true, get: () => (reads++, scrollHeight) },
        clientHeight: { configurable: true, get: () => clientHeight },
        scrollTop: {
          configurable: true,
          get: () => top,
          set: (v: number) => {
            top = Math.max(0, Math.min(v, scrollHeight - clientHeight));
          },
        },
      });
      // Seed at bottom on first visit, then simulate clicking another session in the sidebar.
      top = 1540;
      el.dispatchEvent(new Event("scroll"));
      document.dispatchEvent(new Event("pointerdown", { bubbles: true }));

      // Hide in <Activity>, then simulate browser clamping scrollTop during hide/reveal reflow.
      reads = 0;
      await act(async () => {
        setMode?.("hidden");
      });
      expect(reads, "a page that goes is not laid out once more").toBe(0);
      top = 1450;
      await act(async () => {
        setMode?.("visible");
      });
      await act(async () => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      });

      expect(top).toBe(1540);
      expect(document.querySelector(`[aria-label="${S.chat.jumpToLatest}"]`)).toBeNull();

      // Post-reveal composer/table reflow clamps scrollTop before any new user input: still following.
      clientHeight = 550;
      scrollHeight = 2089;
      top = 1450;
      await act(async () => {
        el.dispatchEvent(new Event("scroll"));
      });
      expect(document.querySelector(`[aria-label="${S.chat.jumpToLatest}"]`)).toBeNull();
    } finally {
      await unmountAll();
    }
  });

  // The row of a queued message leaves: the view is taller, the transcript shorter for a moment,
  // and the browser has pulled the view up. No one scrolled.
  const HAND_OFF = 420;
  const type = (kind: string, target: EventTarget = document.body, key?: string) =>
    target.dispatchEvent(
      key === undefined
        ? new Event(kind, { bubbles: true })
        : new KeyboardEvent(kind, { key, bubbles: true }),
    );
  type Given = readonly [kind: string, where: "transcript" | "elsewhere", key?: string];
  const cases: [name: string, before: Given[], atOnce: boolean, later: boolean][] = [
    ["a press on a panel's button", [["pointerdown", "elsewhere"]], true, true],
    ["a shortcut", [["keydown", "elsewhere", "j"]], true, true],
    ["the wheel turned over a panel", [["wheel", "elsewhere"]], true, true],
    ["Page Up with nothing focused", [["keydown", "elsewhere", "PageUp"]], false, true],
    ["Page Up in the transcript", [["keydown", "transcript", "PageUp"]], false, true],
    ["Tab", [["keydown", "elsewhere", "Tab"]], false, true],
    [
      "a press in the transcript that moved nothing",
      [
        ["pointerdown", "transcript"],
        ["pointerup", "transcript"],
      ],
      false,
      true,
    ],
    [
      "words dragged out of the transcript",
      [
        ["pointerdown", "transcript"],
        ["dragend", "transcript"],
      ],
      false,
      true,
    ],
    ["the mouse still down on the scrollbar", [["pointerdown", "transcript"]], false, false],
    ["a jump of the outline or the search", [[READER_JUMP, "transcript"]], false, true],
  ];
  for (const [name, before, atOnce, later] of cases)
    for (const [when, follows] of [
      ["at once", atOnce],
      ["a while", later],
    ] as const)
      it(`${name}, ${when} before the layout changes: the view ${follows ? "stays with the end" : "is the reader's"}`, async () => {
        const scrollElRef = { current: null as HTMLDivElement | null };
        const ctx: StreamRenderContext = {
          pendingApprovals: new Map(),
          onApprove: async () => {},
          origin: [],
          taskRunning: false,
        };
        await mount(
          createElement(
            LocaleProvider,
            null,
            createElement(RouterStream, {
              items: [{ kind: "assistant_text", id: 1, text: "The reply", streaming: false }],
              version: 1,
              ctx,
              scrollElRef,
              onAddExcerpt: () => {},
            }),
          ),
        );
        try {
          const el = scrollElRef.current!;
          let [scrollHeight, clientHeight, top] = [2000, 460, 1540];
          Object.defineProperties(el, {
            scrollHeight: { configurable: true, get: () => scrollHeight },
            clientHeight: { configurable: true, get: () => clientHeight },
            scrollTop: {
              configurable: true,
              get: () => top,
              set: (v: number) => {
                top = Math.max(0, Math.min(v, scrollHeight - clientHeight));
              },
            },
          });
          await act(async () => {
            type("scroll", el);
            for (const [kind, where, key] of before)
              type(kind, where === "transcript" ? el : document.body, key);
            if (when === "a while") await new Promise((resolve) => setTimeout(resolve, HAND_OFF));
            [scrollHeight, clientHeight, top] = [2089, 500, 1470];
            type("scroll", el);
          });
          const away = document.querySelector(`[aria-label="${S.chat.jumpToLatest}"]`);
          expect(away === null).toBe(follows);
        } finally {
          await unmountAll();
        }
      });

  it("a press in the message box ends what an earlier one in the transcript counted for", async () => {
    const scrollElRef = { current: null as HTMLDivElement | null };
    const ctx: StreamRenderContext = {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
    };
    await mount(
      createElement(
        LocaleProvider,
        null,
        createElement("div", { "data-slot": "prompt-input-dock" }, createElement("button")),
        createElement(RouterStream, {
          items: [{ kind: "assistant_text", id: 1, text: "The reply", streaming: false }],
          version: 1,
          ctx,
          scrollElRef,
          onAddExcerpt: () => {},
        }),
      ),
    );
    try {
      const el = scrollElRef.current!;
      let [scrollHeight, clientHeight, top] = [2000, 460, 1540];
      Object.defineProperties(el, {
        scrollHeight: { configurable: true, get: () => scrollHeight },
        clientHeight: { configurable: true, get: () => clientHeight },
        scrollTop: {
          configurable: true,
          get: () => top,
          set: (v: number) => {
            top = Math.max(0, Math.min(v, scrollHeight - clientHeight));
          },
        },
      });
      await act(async () => {
        type("scroll", el);
        type("pointerdown", el);
        type("pointerup", el);
        type("pointerdown", document.querySelector('[data-slot="prompt-input-dock"] button')!);
        [scrollHeight, clientHeight, top] = [2089, 500, 1470];
        type("scroll", el);
      });
      expect(document.querySelector(`[aria-label="${S.chat.jumpToLatest}"]`)).toBeNull();
    } finally {
      await unmountAll();
    }
  });

  it("preserves scroll position and stays unfollowed when the user had scrolled up before <Activity> hide", async () => {
    const scrollElRef = { current: null as HTMLDivElement | null };
    const items: ChatItem[] = [
      { kind: "user_text", id: 1, text: "First prompt" },
      { kind: "assistant_text", id: 2, text: "Final reply at the bottom", streaming: false },
    ];
    const ctx: StreamRenderContext = {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
    };
    let setMode: ((mode: "visible" | "hidden") => void) | null = null;
    function Harness() {
      const [mode, update] = useState<"visible" | "hidden">("visible");
      setMode = update;
      return createElement(
        LocaleProvider,
        null,
        createElement(
          MemoryRouter,
          { initialEntries: ["/chat/s-2"] },
          createElement(Activity, {
            mode,
            children: createElement(MessageStream, {
              items,
              version: 1,
              ctx,
              scrollElRef,
              onAddExcerpt: () => {},
            }),
          }),
        ),
      );
    }
    await mount(createElement(Harness));
    try {
      const el = scrollElRef.current!;
      const scrollHeight = 2000;
      const clientHeight = 460;
      let top = 1540;
      Object.defineProperties(el, {
        scrollHeight: { configurable: true, get: () => scrollHeight },
        clientHeight: { configurable: true, get: () => clientHeight },
        scrollTop: {
          configurable: true,
          get: () => top,
          set: (v: number) => {
            top = Math.max(0, Math.min(v, scrollHeight - clientHeight));
          },
        },
      });
      // Establish initial bottom position, then scroll upward via wheel + scroll event.
      await act(async () => {
        el.dispatchEvent(new Event("scroll"));
        document.dispatchEvent(new Event("pointerdown", { bubbles: true }));
        el.dispatchEvent(new WheelEvent("wheel", { deltaY: -120, bubbles: true }));
        top = 420;
        el.dispatchEvent(new Event("scroll"));
      });
      expect(document.querySelector(`[aria-label="${S.chat.jumpToLatest}"]`)).not.toBeNull();

      // Switch away (<Activity mode="hidden">); browser clamps scrollTop to 0 while display:none.
      await act(async () => {
        setMode?.("hidden");
      });
      top = 0;

      // Switch back (<Activity mode="visible">): must restore scrollTop=420 and keep follow OFF.
      await act(async () => {
        setMode?.("visible");
      });
      await act(async () => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      });

      expect(top).toBe(420);
      expect(document.querySelector(`[aria-label="${S.chat.jumpToLatest}"]`)).not.toBeNull();
    } finally {
      await unmountAll();
    }
  });

  it("renders enough trailing blocks while following to cover viewport + overscan even when blocks are short", async () => {
    const scrollElRef = { current: null as HTMLDivElement | null };
    const items: ChatItem[] = [];
    for (let i = 1; i <= 30; i++) {
      items.push({ kind: "user_text", id: i * 2 - 1, text: `Short prompt ${i}` });
      items.push({
        kind: "assistant_text",
        id: i * 2,
        text: `Short reply ${i}`,
        streaming: false,
      });
    }
    const ctx: StreamRenderContext = {
      pendingApprovals: new Map(),
      onApprove: async () => {},
      origin: [],
      taskRunning: false,
    };
    const origRO = globalThis.ResizeObserver;
    const roInstances: Array<{ cb: ResizeObserverCallback; targets: Element[] }> = [];
    globalThis.ResizeObserver = class MockRO {
      cb: ResizeObserverCallback;
      targets: Element[] = [];
      constructor(cb: ResizeObserverCallback) {
        this.cb = cb;
        roInstances.push(this);
      }
      observe(target: Element) {
        this.targets.push(target);
      }
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;

    try {
      await mount(
        createElement(
          LocaleProvider,
          null,
          createElement(
            MemoryRouter,
            { initialEntries: ["/chat/s-short"] },
            createElement(MessageStream, {
              items,
              version: 1,
              ctx,
              scrollElRef,
              onAddExcerpt: () => {},
            }),
          ),
        ),
      );
      const el = scrollElRef.current!;
      Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 1200 });
      // Report short 40px block heights to the item ResizeObserver: 12 * 40 = 480px < 1200 + 800 = 2000px.
      await act(async () => {
        for (const inst of roInstances) {
          const itemTargets = inst.targets.filter((t) => t !== el && t !== el.firstElementChild);
          if (itemTargets.length > 0) {
            inst.cb(
              itemTargets.map(
                (target) =>
                  ({
                    target,
                    borderBoxSize: [{ blockSize: 40, inlineSize: 600 }],
                    contentRect: { height: 40, width: 600 },
                  }) as unknown as ResizeObserverEntry,
              ),
              inst as unknown as ResizeObserver,
            );
          }
        }
      });
      // Initially 12 blocks = 6 prompts + 6 replies. After reporting 40px block heights (12 * 40 =
      // 480px < 1200 + 800 = 2000px), trailingStart must expand well past the initial 6 prompts.
      const renderedPrompts = [...el.querySelectorAll("[data-outline-anchor]")].length;
      expect(renderedPrompts).toBeGreaterThan(6);
    } finally {
      globalThis.ResizeObserver = origRO;
      await unmountAll();
    }
  });
});
