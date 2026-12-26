// @vitest-environment jsdom
/**
 * The Task Manager's entry for collecting CPU and memory (the task-manager plugin's web half): one
 * entry of the header's "…" menu, for on and for off.
 *
 * - Given an administrator, the entry says what it would do now, writes the plugin's own setting, and
 *   says the other thing once the server has it. The focus stays with the menu's button.
 * - Given a write the server refuses, the entry says what it said.
 * - Given `/tasks#collect`, the menu it is in is open.
 * - Given a member, there is no entry; the title's "?" says who has it, only while collection is off.
 * - Given a server older than the setting, there is neither.
 */
// The face's host first: the page reads the tree through the app's `apiFetch`.
import "../src/web-app/plugin-host";
import { createElement as h } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { TaskSystemUsage, TaskTreeResponse } from "../../../plugins/task-manager/src/types";
import { TaskManagerPage } from "../../../plugins/task-manager/src/web/task-manager-page";
import { LocaleProvider } from "../src/state/locale";
import { ThemeProvider } from "../src/state/theme";
import { click, mount, run, unmountAll, waitFor } from "./helpers/dom";
import { apiError, json, stubFetch } from "./helpers/fetch";

const NO_TOKENS = { cacheRead: 0, cacheWrite: 0, output: 0, total: 0, requests: 0, cost: null };

let refuse = false;
let writes: unknown[] = [];

async function open(systemUsage: TaskSystemUsage | undefined) {
  let usage = systemUsage;
  stubFetch((request) => {
    if (request.path === "/api/admin/plugin-config" && request.method === "PUT") {
      writes.push(request.body);
      if (refuse) return apiError(403, "forbidden");
      const { values } = request.body as { values: { collectSystemUsage: boolean } };
      usage = { ...usage!, collecting: values.collectSystemUsage };
      return json({ plugins: [] });
    }
    if (request.path !== "/api/me/tasks") return apiError(404, "not_found");
    return json({
      at: "2026-12-11T08:00:00.000Z",
      machine: "box",
      users: [],
      tokens: NO_TOKENS,
      idleTotal: 0,
      ...(usage === undefined ? {} : { systemUsage: usage }),
    } satisfies TaskTreeResponse);
  });
  const { container } = await mount(
    h(LocaleProvider, null, h(ThemeProvider, null, h(TaskManagerPage))),
  );
  await waitFor(() => container.querySelector("[data-task-rows]") !== null);
  return container;
}

/** The header's "…" button; undefined while the menu would be empty. */
const more = (page: Element) =>
  [...page.querySelectorAll<HTMLElement>("button")].find(
    (el) =>
      el.getAttribute("aria-label") === "更多操作" ||
      el.getAttribute("aria-label") === "More actions",
  );
const START = "采集 CPU 与内存";
const STOP = "停止采集 CPU 与内存";
/** The open menu's entries, by their words. */
const entries = () =>
  [...document.querySelectorAll<HTMLElement>(".pk-page-header-menu button")].map(
    (el) => el.textContent,
  );
const press = (words: string) =>
  click(
    [...document.querySelectorAll<HTMLElement>(".pk-page-header-menu button")].find(
      (el) => el.textContent === words,
    )!,
  );
const NOTE = "未采集 CPU 与内存";

beforeEach(() => {
  localStorage.setItem("penguin.lang", "zh");
  refuse = false;
  writes = [];
  vi.stubGlobal("matchMedia", (media: string) => ({
    matches: false,
    media,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
});
afterEach(async () => {
  await unmountAll();
  localStorage.clear();
});

it("turns collection on and off from the header's menu", async () => {
  const page = await open({ collecting: false, canChange: true });
  await click(more(page)!);
  expect(entries()).toEqual([START]);
  await press(START);
  await waitFor(() => writes.length === 1 && document.activeElement === more(page));
  await click(more(page)!);
  await waitFor(() => entries().includes(STOP));
  await press(STOP);
  await waitFor(() => writes.length === 2);
  await click(more(page)!);
  await waitFor(() => entries().includes(START));
  expect(writes).toEqual([
    { name: "task-manager", values: { collectSystemUsage: true } },
    { name: "task-manager", values: { collectSystemUsage: false } },
  ]);
});

it("opens its menu when the address names it", async () => {
  window.history.replaceState(null, "", "/tasks#collect");
  await open({ collecting: false, canChange: true });
  await waitFor(() => entries().includes(START));
  await unmountAll();
  await open({ collecting: true, canChange: true });
  await waitFor(() => entries().includes(STOP));
  window.history.replaceState(null, "", "/tasks");
});

it("opens its menu when the address comes to name it on the page itself", async () => {
  await open({ collecting: false, canChange: true });
  expect(entries()).toEqual([]);
  window.history.replaceState(null, "", "/tasks#collect");
  await run(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
  await waitFor(() => entries().includes(START));
  window.history.replaceState(null, "", "/tasks");
});

it("opens its menu when a link of the app leads to it on the page itself", async () => {
  // The router pushes its entry, which the Navigation API alone tells.
  const navigation = new EventTarget();
  vi.stubGlobal("navigation", navigation);
  await open({ collecting: false, canChange: true });
  const go = (navigationType: string) =>
    run(() =>
      navigation.dispatchEvent(Object.assign(new Event("currententrychange"), { navigationType })),
    );
  window.history.pushState({ key: "a" }, "", "/tasks#collect");
  await go("replace");
  expect(entries()).toEqual([]);
  await go("push");
  await waitFor(() => entries().includes(START));
  window.history.replaceState(null, "", "/tasks");
});

it("says what it said when the server refuses", async () => {
  refuse = true;
  const page = await open({ collecting: false, canChange: true });
  await click(more(page)!);
  await press(START);
  await waitFor(() => writes.length === 1);
  await click(more(page)!);
  await waitFor(() => entries().includes(START));
});

/** What the "?" beside the title says. */
async function told(page: Element): Promise<string> {
  await click(page.querySelector('[data-slot="info-popover-trigger"]')!);
  await waitFor(() => document.querySelector('[data-slot="info-popover-content"]') !== null);
  return document.querySelector('[data-slot="info-popover-content"]')!.textContent!;
}

it("tells a member who has it, only while collection is off", async () => {
  const off = await open({ collecting: false, canChange: false });
  expect(more(off)).toBeUndefined();
  expect(await told(off)).toContain(NOTE);
  await unmountAll();
  const on = await open({ collecting: true, canChange: false });
  expect(more(on)).toBeUndefined();
  expect(await told(on)).not.toContain(NOTE);
});

it("offers nothing on a server without the setting", async () => {
  const page = await open(undefined);
  expect(more(page)).toBeUndefined();
  expect(await told(page)).not.toContain(NOTE);
});
