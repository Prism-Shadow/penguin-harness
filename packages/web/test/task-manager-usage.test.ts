// @vitest-environment jsdom
/**
 * The Task Manager's switch for collecting CPU and memory (the task-manager plugin's web half): one
 * control at a time, for on and for off.
 *
 * - Given an administrator and collection off, a card has the switch: it shows the new value at once,
 *   writes the plugin's own setting, and leaves the page once the figures are there. Stopping is then
 *   in the header's "…" menu, and brings the card back. The focus goes to the one that is there.
 * - Given a write the server refuses, the switch goes back.
 * - Given `/tasks#collect`, the focus is on the switch, or on the "…" menu while collection is on.
 * - Given a member, there is no switch: a line says who has it while collection is off, and nothing
 *   while it is on.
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
  await waitFor(() => container.querySelector('[data-slot="stat"]') !== null);
  return container;
}

const toggle = (page: Element) => page.querySelector<HTMLElement>('[role="switch"]');
const isOn = (page: Element) => toggle(page)?.getAttribute("aria-checked");
/** The header's "…" button; undefined while the menu would be empty. */
const more = (page: Element) =>
  [...page.querySelectorAll<HTMLElement>("button")].find(
    (el) =>
      el.getAttribute("aria-label") === "更多操作" ||
      el.getAttribute("aria-label") === "More actions",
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

it("turns collection on from the card and off from the header's menu", async () => {
  const page = await open({ collecting: false, canChange: true });
  expect(isOn(page)).toBe("false");
  expect(more(page)).toBeUndefined();
  toggle(page)!.focus();
  await click(toggle(page)!);
  await waitFor(() => toggle(page) === null);
  expect(document.activeElement).toBe(more(page));
  await click(more(page)!);
  const stop = [...document.querySelectorAll<HTMLElement>(".pk-page-header-menu button")].find(
    (el) => el.textContent === "停止采集 CPU 与内存",
  )!;
  await click(stop);
  await waitFor(() => isOn(page) === "false");
  expect(more(page)).toBeUndefined();
  await waitFor(() => document.activeElement === toggle(page));
  expect(writes).toEqual([
    { name: "task-manager", values: { collectSystemUsage: true } },
    { name: "task-manager", values: { collectSystemUsage: false } },
  ]);
});

it("takes the focus when the address names it", async () => {
  window.history.replaceState(null, "", "/tasks#collect");
  const off = await open({ collecting: false, canChange: true });
  expect(document.activeElement).toBe(toggle(off));
  await unmountAll();
  const on = await open({ collecting: true, canChange: true });
  expect(document.activeElement).toBe(more(on));
  window.history.replaceState(null, "", "/tasks");
});

it("takes the focus when the address comes to name it on the page itself", async () => {
  const page = await open({ collecting: false, canChange: true });
  expect(document.activeElement).not.toBe(toggle(page));
  window.history.replaceState(null, "", "/tasks#collect");
  await run(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
  expect(document.activeElement).toBe(toggle(page));
  window.history.replaceState(null, "", "/tasks");
});

it("takes the focus when a link of the app leads to it on the page itself", async () => {
  // The router pushes its entry, which the Navigation API alone tells.
  const navigation = new EventTarget();
  vi.stubGlobal("navigation", navigation);
  const page = await open({ collecting: false, canChange: true });
  const go = (navigationType: string) =>
    run(() =>
      navigation.dispatchEvent(Object.assign(new Event("currententrychange"), { navigationType })),
    );
  window.history.pushState({ key: "a" }, "", "/tasks#collect");
  await go("replace");
  expect(document.activeElement).not.toBe(toggle(page));
  await go("push");
  expect(document.activeElement).toBe(toggle(page));
  window.history.replaceState(null, "", "/tasks");
});

it("goes back when the server refuses", async () => {
  refuse = true;
  const page = await open({ collecting: false, canChange: true });
  await click(toggle(page)!);
  await waitFor(() => writes.length === 1 && isOn(page) === "false");
});

it("tells a member who has the switch, only while collection is off", async () => {
  const off = await open({ collecting: false, canChange: false });
  expect(toggle(off)).toBeNull();
  expect(off.textContent).toContain(NOTE);
  await unmountAll();
  const on = await open({ collecting: true, canChange: false });
  expect(toggle(on)).toBeNull();
  expect(on.textContent).not.toContain(NOTE);
});

it("offers nothing on a server without the setting", async () => {
  const page = await open(undefined);
  expect(toggle(page)).toBeNull();
  expect(page.textContent).not.toContain(NOTE);
});
