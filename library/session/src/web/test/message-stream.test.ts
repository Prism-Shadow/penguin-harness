// @vitest-environment jsdom
/**
 * MessageStream hands the links in its Markdown the conversation's Workspace and file opener
 * (react-dom/server static markup; the one press below is driven in a live DOM). Static markup
 * carries no handlers, so replyLinkBehavior is wrapped rather than replaced: every call still
 * returns the real behaviour, and the test keeps what the link adapter spread onto each rendered
 * anchor in order to click it.
 * Under the App's page table, one reply's links each go where they name (a live DOM).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentProps, type MouseEvent } from "react";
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
  S,
  setActiveStrings,
  zh,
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

  const stream = (items: ChatItem[], taskRunning = false) =>
    renderToStaticMarkup(
      createElement(RouterStream, {
        items,
        version: 1,
        ctx: { ...ctx, taskRunning, onRetry: async () => {} },
        onAddExcerpt: () => {},
      }),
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

  it("held: the top offers Load earlier, its press asks for the previous window, and scrolling up asks nothing", async () => {
    expect(pressNames(top({ held: true }))).toEqual([S.chat.loadEarlier]);
    const onLoad = await scrolledToTop(true);
    expect(onLoad).not.toHaveBeenCalled();
    await click(button(S.chat.loadEarlier));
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

  it("once answered, the form is read-only and shows the answers that were sent", () => {
    const html = stream(transcript(1));
    expect(tags(html, "button", 'type="submit"')).toHaveLength(0);
    expect(tags(html, "input", 'value="billing-api"', 'disabled=""')).toHaveLength(1);
    expect(tags(html, "input", NUMBER, 'value="5"')).toHaveLength(1);
    expect(tags(html, "input", 'value="2"')).toHaveLength(0);
    expect(tags(html, "span", 'role="switch"', 'aria-checked="false"')).toHaveLength(1);
  });
});
