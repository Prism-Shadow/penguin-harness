// @vitest-environment jsdom
/**
 * A plugin's page in Settings, as the settings page drives it (features/settings/
 * plugins-section.tsx in its plugin scope), against the plugin-config route behind the fetch fake.
 *
 * - An action the report places on its version element asks first: clicking Retry opens the
 *   confirmation and sends nothing; confirming sends that one action.
 * - The report's "check again" runs at once, with no confirmation, whether it sits at the checks'
 *   heading or, with no checks, among the primary actions.
 * - A check that ends while a change is being stored leaves the controls off until that is stored,
 *   on a page that asks before a change too.
 * - While the program is being prepared, the page reads the groups again every few seconds, and
 *   stops once the report says it is installed.
 * - Settings that could not be read say so, with a Retry that is seen to ask and holds the focus until
 *   they are there; then the focus goes on to the first of them.
 * - With a connected machine, the page offers the machine picker, and picking the machine shows
 *   that machine's groups for this plugin.
 * - A picked machine that marks no group with its plugin is not said to have no options: the page
 *   points to the plugin sources page, where a machine on an older build lists them.
 * - A plugin only the machine has gets its own row under Settings › Plugins once the machine
 *   answers (after this server has), named by the machine's answer; its page opens on that
 *   machine, and switched to this server it says the plugin is not installed here.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement as h, type ComponentType } from "react";
import type { PluginConfigEntry } from "@prismshadow/penguin-server/api";
import { setActiveStrings, zh, en } from "@prismshadow/penguin-web/internal";
import { SaveGuard } from "@prismshadow/penguin-library-setting/web/plugin-config-card";
import { PluginsSection } from "@prismshadow/penguin-library-setting/web/plugins-section";
import { SettingsRoutePage } from "@prismshadow/penguin-library-setting/web/settings-route";
import { SidebarProvider } from "@prismshadow/penguin-kit";
import {
  MACHINE,
  draftWorld,
  mountInWorld,
} from "@prismshadow/penguin-web/test-helpers/draft-world";
import {
  button,
  click,
  dialogs,
  hasButton,
  mount,
  run,
  switchNamed,
  unmountAll,
  waitFor,
} from "@prismshadow/penguin-web/test-helpers/dom";
import {
  apiError,
  json,
  stubFetch,
  type FakeFetch,
  type FetchRequest,
} from "@prismshadow/penguin-web/test-helpers/fetch";

// The frame's socket is the test's own, as in the draft suites.
vi.mock("@prismshadow/penguin-web/test/socket-stand-in", async (importActual) => {
  const actual = await importActual<typeof import("@prismshadow/penguin-web/internal")>();
  const { socketWorld } = await import("@prismshadow/penguin-web/test-helpers/api-socket-world");
  return { ...actual, apiSocket: socketWorld.apiSocket };
});

const PKG = "@acme/helper";

/** The settings page in this plugin's scope, as its plugin page mounts it. */
const pluginPage = () => h(PluginsSection as ComponentType<{ plugin: string }>, { plugin: PKG });

const entry = (report: PluginConfigEntry["report"]): PluginConfigEntry => ({
  name: "acme-helper",
  plugin: PKG,
  configuration: { title: "Acme Helper", properties: {} },
  values: {},
  ...(report !== undefined ? { report } : {}),
  actions: [
    { id: "install", title: "Retry" },
    { id: "check", title: "Check again" },
  ],
});

const FAILED = entry({
  version: { name: "acme-desktop", state: "failed", action: "install" },
  checks: [{ id: "display", label: "Display", state: "ok" }],
  recheck: "check",
});

const isConfig = (r: FetchRequest) => r.path === "/api/admin/plugin-config";
const isAction = (r: FetchRequest) =>
  r.path === "/api/admin/plugin-config/action" && r.method === "POST";

/** The plugin-config route: reads answer `current()`, an action answers ok with the same. */
function configServer(current: () => PluginConfigEntry[]): FakeFetch {
  return stubFetch((r) => {
    if (isConfig(r)) return json({ plugins: current() });
    if (isAction(r)) return json({ ok: true, message: "Done.", plugins: current() });
    return apiError(404, "not_found");
  });
}

const posts = (fetch: FakeFetch) => fetch.requests.filter(isAction).map((r) => r.body);
const versionState = () =>
  document.querySelector<HTMLElement>("[data-version-state]")?.dataset.versionState;

/**
 * Picks an entry of the open machine picker (a kit `Select` option) by its words, as a mouse
 * does: a press on it, then its click — the select takes a click only from a press that started
 * on the entry.
 */
async function choose(name: string): Promise<void> {
  const found = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(
    (o) => o.textContent?.trim() === name,
  );
  if (found === undefined) throw new Error(`no option named ${JSON.stringify(name)}`);
  await run(() => found.dispatchEvent(new Event("pointerdown", { bubbles: true })));
  await click(found);
}

describe("a plugin's page", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    vi.useRealTimers();
    await unmountAll();
  });

  it("asks before running Retry, and sends it only once confirmed", async () => {
    const fetch = configServer(() => [FAILED]);
    await mount(pluginPage());
    await waitFor(() => hasButton("Retry"));
    await click(button("Retry"));
    expect(dialogs()).toHaveLength(1);
    expect(posts(fetch)).toEqual([]);
    // The confirm names the action and its button repeats it.
    const confirm = Array.from(
      document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button'),
    ).find((b) => b.textContent?.trim() === "Retry");
    expect(confirm).toBeDefined();
    await click(confirm!);
    expect(posts(fetch)).toEqual([{ name: "acme-helper", action: "install" }]);
  });

  it.each([
    ["at the checks' heading", FAILED],
    [
      "among the primary actions when there are no checks",
      entry({ version: { name: "acme-desktop", state: "preparing" }, recheck: "check" }),
    ],
  ])("runs check again at once, %s", async (_, shown) => {
    const fetch = configServer(() => [shown]);
    await mount(pluginPage());
    await waitFor(() => hasButton("Check again"));
    await click(button("Check again"));
    expect(dialogs()).toHaveLength(0);
    expect(posts(fetch)).toEqual([{ name: "acme-helper", action: "check" }]);
  });

  it("keeps the controls off while a change is stored, also when a check ends meanwhile", async () => {
    const gate = () => {
      let open!: () => void;
      const shut = new Promise<void>((done) => (open = done));
      return { shut, open: () => run(open) };
    };
    const [asked, checked, stored] = [gate(), gate(), gate()];
    const group: PluginConfigEntry = {
      ...FAILED,
      configuration: {
        title: "Acme Helper",
        properties: {
          first: { type: "boolean", title: "First" },
          second: { type: "boolean", title: "Second" },
        },
      },
      values: { first: false, second: false },
    };
    const fetch = stubFetch(async (r) => {
      if (isAction(r)) {
        await checked.shut;
        return json({ ok: true, message: "Done.", plugins: [group] });
      }
      if (!isConfig(r)) return apiError(404, "not_found");
      if (r.method === "PUT") await stored.shut;
      return json({ plugins: [group] });
    });
    const puts = () => fetch.requests.filter((r) => isConfig(r) && r.method === "PUT").length;
    const off = (name: string) => switchNamed(name).getAttribute("aria-disabled") === "true";
    // A page that asks: the change waits for the answer, and the check starts before it.
    const guard = async () => {
      await asked.shut;
      return true;
    };
    await mount(h(SaveGuard.Provider, { value: guard }, pluginPage()));
    await waitFor(() => hasButton("Check again"));
    await click(switchNamed("First"));
    await click(button("Check again"));
    await asked.open();
    expect(puts()).toBe(1);
    await checked.open();
    expect(off("Second")).toBe(true);
    await click(switchNamed("Second"));
    expect(puts()).toBe(1);
    await stored.open();
    expect(off("Second")).toBe(false);
  });

  it("reads again while the program is being prepared, and stops once it is installed", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let state: "preparing" | "installed" = "preparing";
    const fetch = configServer(() => [
      entry({ version: { name: "acme-desktop", state }, recheck: "check" }),
    ]);
    const reads = () => fetch.requests.filter(isConfig).length;
    await mount(pluginPage());
    await waitFor(() => versionState() === "preparing");
    expect(reads()).toBe(1);
    state = "installed";
    await act(() => vi.advanceTimersByTimeAsync(2_100));
    await waitFor(() => versionState() === "installed");
    const settled = reads();
    expect(settled).toBe(2);
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(reads()).toBe(settled);
  });

  it("keeps its Retry, and the focus on it, until the settings could be read", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let up = false;
    stubFetch((r) =>
      isConfig(r) && up ? json({ plugins: [FAILED] }) : apiError(503, "unavailable"),
    );
    await mount(pluginPage());
    await waitFor(() => hasButton("Retry"));
    const retry = button("Retry");
    retry.focus();
    await click(retry);
    expect(retry.getAttribute("aria-disabled")).toBe("true");
    await act(() => vi.advanceTimersByTimeAsync(1_000));
    expect(retry.getAttribute("aria-disabled")).not.toBe("true");
    expect(document.activeElement).toBe(retry);
    up = true;
    await click(retry);
    await waitFor(() => versionState() === "failed");
    expect(retry.isConnected).toBe(false);
    expect(document.querySelector("[data-plugin-config]")!.contains(document.activeElement)).toBe(
      true,
    );
  });
});

describe("a plugin's page with a connected machine", () => {
  beforeAll(() => setActiveStrings(en));
  afterAll(() => setActiveStrings(zh));
  afterEach(async () => {
    await unmountAll();
  });

  /** This server declares nothing for the plugin; the machine answers `remote`. */
  const world = (remote: PluginConfigEntry[]) =>
    draftWorld({
      extra: (r) =>
        isConfig(r) ? json({ plugins: r.machine === MACHINE ? remote : [] }) : undefined,
    });

  it("offers the machine picker, and shows the picked machine's groups for the plugin", async () => {
    const { fetch } = world([FAILED]);
    await mountInWorld(pluginPage());
    await waitFor(() => hasButton("Machine"), 40);
    expect(document.querySelector("[data-plugin-config]")).toBeNull();
    await click(button("Machine"));
    await choose("lab");
    await waitFor(() => document.querySelector('[data-plugin-config="acme-helper"]') !== null, 40);
    expect(fetch.requests.filter(isConfig).map((r) => r.machine)).toEqual([null, MACHINE]);
  });

  it("gives a plugin only the machine has a page of its own, opening on that machine", async () => {
    const { fetch } = world([
      { ...FAILED, pluginTitle: "Acme Remote Helper", configuration: { properties: {} } },
    ]);
    await mountInWorld(h(SidebarProvider, null, h(SettingsRoutePage)), "/settings/plugins");
    const row = () =>
      [...document.querySelectorAll("a")].find((a) =>
        a.textContent?.includes("Acme Remote Helper"),
      );
    await waitFor(() => row() !== undefined, 40);
    const reads = fetch.requests.filter(isConfig).map((r) => r.machine);
    expect(reads.indexOf(null)).toBeLessThan(reads.indexOf(MACHINE));
    await click(row()!);
    await waitFor(() => document.querySelector('[data-plugin-config="acme-helper"]') !== null, 40);
    expect(button("Machine").textContent).toContain("lab");
    await click(button("Machine"));
    await choose("This machine");
    await waitFor(
      () => document.body.textContent?.includes("not installed on this server") === true,
      40,
    );
  });

  it("points to plugin sources for a machine that marks no group with its plugin", async () => {
    world([{ name: "acme-old", configuration: { properties: {} }, values: {} }]);
    await mountInWorld(pluginPage());
    await waitFor(() => hasButton("Machine"), 40);
    await click(button("Machine"));
    await choose("lab");
    await waitFor(() => document.body.textContent?.includes("older build") === true, 40);
    expect(document.body.textContent).toContain("Plugin sources");
    expect(document.body.textContent).not.toContain("has no options for this plugin");
  });
});
