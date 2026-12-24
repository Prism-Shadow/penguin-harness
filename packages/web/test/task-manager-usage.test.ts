// @vitest-environment jsdom
/**
 * The Task Manager's switch for collecting CPU and memory (the task-manager plugin's web half): the
 * one place that turns it on and off.
 *
 * - Given an administrator, the switch stands on the page whether collection is on or off, shows
 *   the new value at once, and writes the plugin's own setting; the page's next answer has it.
 * - Given a write the server refuses, the switch goes back.
 * - Given `/tasks#collect`, the switch has the focus.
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
import { click, mount, unmountAll, waitFor } from "./helpers/dom";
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

it("turns collection on and off in one place for an administrator", async () => {
  const page = await open({ collecting: false, canChange: true });
  expect(isOn(page)).toBe("false");
  await click(toggle(page)!);
  await waitFor(() => isOn(page) === "true");
  await click(toggle(page)!);
  await waitFor(() => isOn(page) === "false");
  expect(writes).toEqual([
    { name: "task-manager", values: { collectSystemUsage: true } },
    { name: "task-manager", values: { collectSystemUsage: false } },
  ]);
});

it("takes the focus when the address names it", async () => {
  window.history.replaceState(null, "", "/tasks#collect");
  const page = await open({ collecting: false, canChange: true });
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
