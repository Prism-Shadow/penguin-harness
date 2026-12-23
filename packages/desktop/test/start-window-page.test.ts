/**
 * The start window's views (src/start-window-page.ts): what a start in progress shows, what a
 * failed start tells, and which navigations of the page are commands. And the page a window of the
 * app shows when its own did not load: what happened, and a way to load it again.
 */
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
      "Starting the server",
    );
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
    expect(view.lastStep).toBe("Setting up the default Project");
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
    expect(view.lastStep).toBe("更新数据目录结构");
    expect(view.logFile).toBeNull();
  });

  it("says only that the server exited when it gave no reason", () => {
    const view = failedView({
      locale: "en",
      appName,
      kind: "exited",
      detail: { step: null, reason: null, tail: [] },
      logFile: null,
    });
    expect(view.reason).toBeNull();
    expect(view.lastStep).toBeNull();
    expect(view.summary).toBe("The server exited before it was ready.");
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
    ).toContain('<img alt="" src="data:image/png;base64,iVBORw0KGgo=">');
    expect(
      startWindowHtml({ locale: "en", iconDataUrl: 'data:image/png;base64,x"><script>' }),
    ).not.toContain("<img");
  });
});

describe("the page of a window that did not load", () => {
  it("says so in the app's language, and loads the app again", () => {
    const at = "http://127.0.0.1:4100/";
    const en = windowFailedHtml({ locale: "en", retryUrl: at });
    expect(en).toContain('<html lang="en"');
    expect(en).toContain("This window couldn't load");
    expect(en).toContain(`href="${at}">Retry</a>`);
    const zh = windowFailedHtml({ locale: "zh", retryUrl: at });
    expect(zh).toContain('<html lang="zh-CN"');
    expect(zh).toContain("此窗口未能加载");
    expect(zh).toContain(`href="${at}">重试</a>`);
  });

  it("runs no script, and its address cannot add markup", () => {
    const html = windowFailedHtml({ locale: "en", retryUrl: 'http://x/"><script>1</script>' });
    expect(html).not.toContain("<script");
    expect(html).toContain("default-src 'none'");
  });
});
