/**
 * The start window's views (src/start-window-page.ts): what a start in progress shows, what a
 * failed start tells, and which navigations of the page are commands. And the page a window of the
 * app shows when its own did not load: what happened, and a way to load it again.
 */
import { START_STEPS } from "@prismshadow/penguin-server/start-progress";
import { describe, expect, it } from "vitest";
import {
  failedView,
  parseStartWindowCommand,
  startingView,
  startWindowHtml,
  windowFailedHtml,
} from "../src/start-window-page.js";

const appName = "PenguinHarness";

describe("the start window while the server starts", () => {
  it("shows the step the server is on, in the app's language", () => {
    const en = startingView({ locale: "en", appName, step: "build-platform", startedAt: 0 });
    const zh = startingView({ locale: "zh", appName, step: "build-platform", startedAt: 0 });
    expect(en.step).toBe("Preparing Projects and Agents");
    expect(zh.step).toBe("准备 Project 与 Agent");
    expect(zh.heading).toContain(appName);
  });

  it("says the server is starting before it has reported a step", () => {
    expect(startingView({ locale: "en", appName, step: null, startedAt: 0 }).step).toBe(
      "Getting ready",
    );
  });
});

describe("the start window's bar", () => {
  it("has one stage for each step the server reports, and moves on with it", () => {
    const html = startWindowHtml({ locale: "en", iconDataUrl: null });
    const bar = html.slice(html.indexOf('id="bar"'), html.indexOf('id="step"'));
    expect(bar.split('data-slot="staged-progress-stage"').length - 1).toBe(START_STEPS.length);
    const stage = (step: (typeof START_STEPS)[number] | null) =>
      startingView({ locale: "en", appName, step, startedAt: 0 }).stage;
    expect([stage(null), ...START_STEPS.map(stage)]).toEqual([0, 0, 1, 2, 3, 4, 5, 6]);
  });
});

describe("the start window after a failed start", () => {
  it("tells a stall by how long the server was silent and the step it was on", () => {
    const view = failedView({
      locale: "en",
      appName,
      kind: "stalled",
      detail: { step: "seed-admin", reason: null, tail: ["[plugins] listed"], silentMs: 120_400 },
      logFile: "/home/me/.config/PenguinHarness/logs/desktop.log",
    });
    expect(view.summary).toContain("120 s");
    expect(view.lastStep).toBe("Setting up the first Project");
    expect(view.output).toEqual(["[plugins] listed"]);
    expect(view.logFile).toBe("/home/me/.config/PenguinHarness/logs/desktop.log");
  });

  it("shows the reason a server gave for stopping, as it gave it", () => {
    const reason = 'LayoutMigrationError: The data root holds a Project named "projects".';
    const view = failedView({
      locale: "zh",
      appName,
      kind: "exited",
      detail: { step: "migrate-data-root", reason, tail: [reason] },
      logFile: null,
    });
    expect(view.reason).toBe(reason);
    expect(view.lastStep).toBe("更新数据");
    expect(view.logFile).toBeNull();
  });

  it("says what to do when the server gave no reason, naming the log only where there is one", () => {
    const view = failedView({
      locale: "en",
      appName,
      kind: "exited",
      detail: { step: null, reason: null, tail: [] },
      logFile: null,
    });
    expect(view.reason).toBeNull();
    expect(view.lastStep).toBeNull();
    expect(view.summary).toBe("It stopped before it was ready. Try again.");
    const summary = (kind: "stalled" | "unanswered", locale: "en" | "zh") =>
      failedView({
        locale,
        appName,
        kind,
        detail: { step: null, reason: null, tail: [], silentMs: 120_000 },
        logFile: "/logs/desktop.log",
      }).summary;
    expect(summary("unanswered", "en")).toBe(
      "It started, but doesn’t answer. Try again. If it happens again, open the log.",
    );
    expect(summary("stalled", "zh")).toBe(
      "已有 120 秒没有任何进展。请重试；如果再次发生，请打开日志。",
    );
  });
});

describe("the start window's page", () => {
  it("takes its buttons' links as commands and nothing else", () => {
    expect(parseStartWindowCommand("penguin-start:retry")).toBe("retry");
    expect(parseStartWindowCommand("penguin-start://open-log/")).toBe("open-log");
    expect(parseStartWindowCommand("penguin-start:quit")).toBe("quit");
    expect(parseStartWindowCommand("penguin-start:rm -rf")).toBeNull();
    expect(parseStartWindowCommand("https://example.invalid/retry")).toBeNull();
  });

  it("shows an icon only when it is a PNG data URL", () => {
    expect(
      startWindowHtml({ locale: "en", iconDataUrl: "data:image/png;base64,iVBORw0KGgo=" }),
    ).toContain('<img src="data:image/png;base64,iVBORw0KGgo="');
    expect(
      startWindowHtml({ locale: "en", iconDataUrl: 'data:image/png;base64,x"><script>' }),
    ).not.toContain("<img");
  });
});

/** The page's one link: where it goes and what it says. */
const link = (html: string) => /<a [^>]*href="([^"]*)"[^>]*>([^<]*)</.exec(html)?.slice(1);

describe("the page of a window that did not load", () => {
  it("says so in the app's language, and loads the app again", () => {
    const at = "http://127.0.0.1:4100/";
    const en = windowFailedHtml({ locale: "en", retryUrl: at });
    expect(en).toMatch(/<html [^>]*lang="en"/);
    expect(en).toContain("This window couldn’t load");
    expect(link(en)).toEqual([at, "Retry"]);
    const zh = windowFailedHtml({ locale: "zh", retryUrl: at });
    expect(zh).toMatch(/<html [^>]*lang="zh-CN"/);
    expect(zh).toContain("此窗口未能加载");
    expect(link(zh)).toEqual([at, "重试"]);
  });

  it("runs no script, and its address cannot add markup", () => {
    const html = windowFailedHtml({ locale: "en", retryUrl: 'http://x/"><script>1</script>' });
    expect(html).not.toContain("<script");
    expect(html).toContain("default-src 'none'");
  });
});
