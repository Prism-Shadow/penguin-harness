/**
 * The icons on the window's top bar, in every painted frame.
 *
 * - Given the desktop window on a conversation, on a page with a header, in Settings, and in company
 *   mode, when the sidebar is hidden, shown, is turned back half way in either direction, or its
 *   button is pressed twice within 15, 60 or 150 ms, then each icon that is on screen in both states
 *   is one element, drawn once: it never moves by more than half a pixel, and it never fades.
 * - And the folder of a group in the conversation list opens and closes in one step.
 * - And a list read to its end is there again after the sidebar was hidden.
 *
 * What is shared is found by name, whatever draws it, so a second bar that takes the first one's
 * place fails here, and so does one that fades in over it.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { allowCompanyMode, foldSidebar, standInBridge } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const P = "password123";
test.use({ viewport: { width: 1280, height: 800 } });

function installRecorder() {
  /** The most a shared icon may stand from where it was, in px. */
  const STILL = 0.5;
  const HOLDERS =
    '[data-slot="window-nav"], .panel-switches, [data-slot="sidebar-container"], [data-slot="chat-header-actions"], [data-slot="page-header-actions"]';
  const shown = (el) => el.checkVisibility({ visibilityProperty: true });
  /** How much of it one sees: its own opacity through everything that holds it. */
  const opacity = (el) => {
    let by = 1;
    for (let at = el; at !== null; at = at.parentElement)
      by *= Number(getComputedStyle(at).opacity);
    return by;
  };
  /** What a control is called in both states: its button says which way it goes. */
  const nameOf = (control) => {
    if (control === toggle()) return "the sidebar's button";
    const own = control.getAttribute("aria-label") ?? control.textContent;
    return own.split(" · ")[0].trim();
  };
  const toggle = () => document.querySelector('[data-slot="window-nav"] button');
  /** The icons on screen, by the name of their control: more than one where it is drawn twice. */
  const icons = () => {
    const found = new Map();
    for (const holder of document.querySelectorAll(HOLDERS))
      for (const control of holder.querySelectorAll("a, button")) {
        const icon = control.querySelector("svg, img, [data-slot=avatar]");
        const name = nameOf(control);
        if (icon === null || name === "" || !shown(icon) || opacity(icon) < 0.01) continue;
        const { left, top, width } = icon.getBoundingClientRect();
        if (width === 0) continue;
        if (!found.has(name)) found.set(name, []);
        found.get(name).push({ icon, left, top, width, opacity: opacity(icon) });
      }
    return found;
  };
  const title = () =>
    [...document.querySelectorAll('[data-session-toolbar] h1, [data-slot="page-header"] h1')]
      .find(shown)
      ?.getBoundingClientRect().left ?? null;
  const wait = (ms) => new Promise((done) => setTimeout(done, ms));
  /** The next frame, once it is painted. */
  const painted = () =>
    new Promise((done) =>
      requestAnimationFrame(() => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = done;
        port2.postMessage(null);
      }),
    );
  let shared = new Map();
  window.__icons = {
    /** Presses a row and says, for every painted frame, how strong each icon at its start is. */
    async watch(row) {
      const frames = [];
      const start = row.querySelector("svg").parentElement.closest("[aria-hidden]");
      row.click();
      for (const end = performance.now() + 500; performance.now() < end;) {
        await painted();
        frames.push([...start.querySelectorAll("svg")].filter(shown).map(opacity));
      }
      return frames;
    },
    /** Folds and unfolds once, and keeps what is there in both states. Returns the names. */
    async share() {
      const open = icons();
      toggle().click();
      await wait(1200);
      const folded = icons();
      toggle().click();
      await wait(1200);
      const both = [...open].filter(([name, at]) => at.length === 1 && folded.has(name));
      shared = new Map(both);
      return [...shared.keys()];
    },
    /**
     * Presses the button `presses` times, `apart` ms between two, and holds every painted frame to
     * where the icons were. Returns what was wrong, once for each icon, and the title's way.
     */
    async record(presses, apart) {
      const faults = new Map();
      const titles = [title()];
      const note = (name, kind, by) => {
        const key = `${name}: ${kind}`;
        faults.set(key, Math.max(faults.get(key) ?? 0, by));
      };
      let frames = 0;
      let left = presses;
      let end = Infinity;
      const press = () => {
        toggle().click();
        left -= 1;
        if (left === 0) end = performance.now() + 900;
        else if (apart === 0) press();
        else setTimeout(press, apart);
      };
      press();
      while (performance.now() < end) {
        await painted();
        frames += 1;
        titles.push(title());
        const now = icons();
        for (const [name, [was]] of shared) {
          const at = now.get(name) ?? [];
          if (at.length !== 1) note(name, `drawn ${at.length} times`, 1);
          if (!at.some(({ icon }) => icon === was.icon)) note(name, "another element", 1);
          for (const { left, top, opacity } of at) {
            const moved = Math.max(Math.abs(left - was.left), Math.abs(top - was.top));
            if (moved > STILL) note(name, "moved, px", moved);
            // A button that cannot be pressed is pale at rest too.
            if (opacity < was.opacity - 0.001) note(name, "faded by", was.opacity - opacity);
          }
        }
      }
      return {
        faults: [...faults].map(([what, by]) => `${what} (${by.toFixed(2)})`),
        frames,
        titles: titles.filter((at) => at !== null),
      };
    },
  };
}

/** Every way to press the button, and what stays where it is through each. */
async function holdStill(page, expected) {
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(500);
  const shared = await page.evaluate(() => window.__icons.share());
  const WAYS = [
    ["folds", 1, 0],
    ["unfolds", 1, 0],
    ["is turned back while it folds", 2, 120],
    ["folds again", 1, 0],
    ["is turned back while it unfolds", 2, 120],
    ...[0, 15, 60, 150].map((ms) => [`is pressed twice in ${ms} ms, folded`, 2, ms]),
    ["unfolds again", 1, 0],
    ...[0, 15, 60, 150].map((ms) => [`is pressed twice in ${ms} ms, open`, 2, ms]),
  ];
  const found = {};
  for (const [way, presses, apart] of WAYS) {
    const { faults, frames, titles } = await page.evaluate(
      ([presses, apart]) => window.__icons.record(presses, apart),
      [presses, apart],
    );
    if (faults.length > 0) found[way] = faults;
    expect(frames, `${way}: frames`).toBeGreaterThan(5);
    // It was on its way when it was turned back: the title follows the card's edge.
    if (apart === 120 && titles.length > 0)
      expect(Math.max(...titles) - Math.min(...titles), `${way}: under way`).toBeGreaterThan(10);
  }
  expect(found).toEqual({});
  for (const name of expected)
    expect(
      shared.some((s) => s.includes(name)),
      `the bar keeps ${name}: ${shared}`,
    ).toBe(true);
}

/** The mock model every Project here runs on. */
const MODEL = { provider: "custom", modelId: "claude-4-8" };

async function prepare(page, user, prefs = {}) {
  await provisionAndLogin(page.request, user, P);
  await page.addInitScript(standInBridge, "darwin");
  await page.addInitScript(installRecorder);
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, ...prefs });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const id = projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${id}/models`, {
    data: {
      defaultModel: MODEL,
      models: [
        { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
      ],
    },
  });
  expect(put.ok()).toBe(true);
  return id;
}

const ROW = ["the sidebar's button", "后退", "前进", "搜索"];

/** One conversation in the user's Project, on screen. */
async function conversation(page, id) {
  const made = await page.request.post(`${BASE}/api/projects/${id}/agents/default_agent/sessions`, {
    data: MODEL,
  });
  expect(made.ok()).toBe(true);
  const { session } = await made.json();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  await expect(page.locator("[data-session-toolbar] h1")).toBeVisible();
}

test("a conversation", async ({ page }) => {
  test.setTimeout(120_000);
  await conversation(page, await prepare(page, "icons_chat"));
  await holdStill(page, [...ROW, "下侧栏", "右侧栏"]);
});

test("a list at its end is there again after the sidebar folded and unfolded", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 420 });
  const id = await prepare(page, "icons_list_end");
  for (let i = 0; i < 9; i += 1)
    await page.request.post(`${BASE}/api/projects/${id}/agents/default_agent/sessions`, {
      data: MODEL,
    });
  await conversation(page, id);
  const list = page.locator(".main-lists");
  const place = () => list.evaluate((el) => [el.scrollTop, el.scrollHeight - el.clientHeight]);
  await expect.poll(async () => (await place())[1]).toBeGreaterThan(60);
  await page.waitForTimeout(500);
  await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
  const [end] = await place();
  expect(end).toBeGreaterThan(60);
  for (const folded of [true, false, true, false]) await foldSidebar(page, folded);
  expect((await place())[0]).toBeCloseTo(end, 0);
});

test("a group's folder turns in one step, at full strength", async ({ page }) => {
  await conversation(page, await prepare(page, "icons_folder"));
  const row = page.locator("[data-session-group-head] button[aria-expanded]").first();
  await expect(row).toBeVisible();
  // The list itself fades in as it loads.
  await expect
    .poll(() =>
      row.evaluate((el) =>
        el
          .closest('[data-sidebar="content"]')
          .getAnimations({ subtree: true })
          .every((a) => a.playState !== "running" || a.effect.getTiming().iterations === Infinity),
      ),
    )
    .toBe(true);
  for (const expanded of ["false", "true"]) {
    const frames = await row.evaluate((row) => window.__icons.watch(row));
    await expect(row).toHaveAttribute("aria-expanded", expanded);
    expect(frames.length).toBeGreaterThan(5);
    for (const icons of frames) expect(icons).toEqual([1]);
  }
});

test("a page with a header", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, "icons_agents");
  await page.goto(`${BASE}/agents`);
  await expect(page.locator('[data-slot="page-header"] h1').first()).toBeVisible();
  await holdStill(page, ROW);
});

test("Settings", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, "icons_settings");
  await page.goto(`${BASE}/settings/general`);
  await expect(page.locator('nav a[href="/settings/appearance"]').first()).toBeVisible();
  await holdStill(page, ROW);
});

test("company mode", async ({ page }) => {
  test.setTimeout(120_000);
  await allowCompanyMode();
  const id = await prepare(page, "icons_company", { workMode: "company" });
  const made = await page.request.post(`${BASE}/api/projects/${id}/organizations`, {
    data: { orgId: "folding", name: "Folding", mission: "Fold" },
  });
  expect([200, 201, 409], await made.text()).toContain(made.status());
  await page.goto(`${BASE}/org`);
  await expect(page.getByRole("button", { name: /^Folding CEO/ }).first()).toBeVisible();
  await holdStill(page, ROW);
});
