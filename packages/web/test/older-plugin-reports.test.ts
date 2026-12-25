// @vitest-environment jsdom
/**
 * "Report" in a plugin built against the old component library (lib/report/older-plugins.ts). The
 * plugin is test/fixtures/old-plugin/panel.js, as the server's plugin compiler builds it.
 *
 * - Given such a plugin's screen in the app, each of its ways to a report (the action beside a
 *   failure, the one of a failed load, `openReport`, a failure's toast) opens the app's dialog,
 *   holding what failed and the page on screen as its route's pattern.
 * - The same report opens again after the dialog was closed.
 * - Given a report open before the app's root stood, it is shown once the root stands.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, createElement as h, Fragment } from "react";
import { Toaster } from "@prismshadow/penguin-kit";
import { closeReport as closeOlder, openReport as openOlder } from "@prismshadow/penguin-ui";
import { AppToasts } from "../src/lib/app-toasts";
import {
  OlderPluginReports,
  ReportHost,
  closeReport,
  exceptionReport,
  setReportRoute,
} from "../src/lib/report";
import { OldPluginPanel } from "./fixtures/old-plugin/panel.js";
import { click, mount, unmountAll } from "./helpers/dom";

const app = (page: ReturnType<typeof h> | null) =>
  h(Fragment, null, page, h(ReportHost), h(OlderPluginReports), h(Toaster), h(AppToasts));
const shown = () => document.querySelector("[role=dialog] [data-report]")?.textContent ?? null;
const press = (way: string) => {
  const place = document.querySelector(`[data-way="${way}"]`)!;
  return place.querySelector("[data-report-issue]") ?? place;
};

beforeEach(() => setReportRoute(() => "/board/:boardId"));
afterEach(async () => {
  closeReport();
  closeOlder();
  setReportRoute(null);
  await unmountAll();
});

describe("a report from a plugin built against the old library", () => {
  it.each([
    ["action", "pairing failed"],
    ["load", "the board was not loaded"],
    ["call", "a card was lost"],
  ])("opens the app's dialog from its %s", async (way, what) => {
    await mount(app(h(OldPluginPanel)));
    expect(shown()).toBeNull();
    await click(press(way));
    expect(shown()).toContain(`- What happened: ${what}`);
    expect(shown()).toContain("- Page: /board/:boardId");
    expect(shown()).toContain("the board could not be read");
    await act(async () => closeReport());
    await click(press(way));
    expect(shown()).toContain(`- What happened: ${what}`);
  });

  it("opens the app's dialog from a failure's toast", async () => {
    await mount(app(h(OldPluginPanel)));
    await click(press("toast"));
    const action = [...document.querySelectorAll("button")].find((b) =>
      b.closest("[data-slot^=toast]"),
    );
    expect(action).toBeDefined();
    await click(action!);
    expect(shown()).toContain("- What happened: a card was not saved");
  });

  it("shows one that was opened before the app's root stood", async () => {
    openOlder(exceptionReport(new Error("early"), { what: "it came first" }));
    await mount(app(null));
    expect(shown()).toContain("- What happened: it came first");
  });
});
