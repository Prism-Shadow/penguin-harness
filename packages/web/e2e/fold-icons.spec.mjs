/**
 * The icons that the open and the folded sidebar share, in every painted frame.
 *
 * - Given the desktop window on a conversation, on a page with a header, in Settings, and in company
 *   mode, when the sidebar folds, unfolds, is turned back half way in either direction, or its button
 *   is pressed twice within 15, 60 or 150 ms, then each icon that is on screen both open and folded is one element,
 *   drawn once: it never moves by more than half a pixel, and it never fades.
 * - And help, the archived chats and Settings at the foot, which stand beside the account's name open
 *   and above its picture folded, are in no other place, and one of the two is whole in every frame:
 *   not dimmed, and not under the card's edge.
 * - And meanwhile the keyboard reaches each of them once, and a press the one that is seen.
 * - And the folder of a group in the conversation list opens and closes in one step.
 *
 * What is shared is found by name, whatever draws it, so a rail of its own that takes the column's
 * place fails here, and so does one that fades in over it.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { allowCompanyMode, standInBridge } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const P = "password123";
test.use({ viewport: { width: 1280, height: 800 } });

function installRecorder() {
  /** The most a shared icon may stand from where it was, in px. */
  const STILL = 0.5;
  const HOLDERS =
    '[data-slot="window-nav"], [data-slot="sidebar-container"], [data-slot="chat-header-actions"], [data-slot="page-header-actions"]';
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
  /** The icons with a place of their own in each state: where they stand, open and folded. */
  let placed = new Map();
  const cardEdge = () => document.querySelector(".shell-card").getBoundingClientRect().left;
  window.__icons = {
    /** How strong a row's first icon is: less than whole while the list fades in with its page. */
    strength: (row) => opacity(row.querySelector("svg")),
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
      const atFoot = ([, [{ icon }]]) => icon.closest(".sidebar-foot > [data-only]") !== null;
      shared = new Map(both.filter((entry) => !atFoot(entry)));
      placed = new Map(
        both.filter(atFoot).map(([name, at]) => [name, [...at, ...folded.get(name)]]),
      );
      return [...shared.keys(), ...placed.keys()];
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
        const edge = cardEdge();
        for (const [name, places] of placed) {
          const at = now.get(name) ?? [];
          let most = 0;
          for (const { left, top, width, opacity } of at) {
            const off = Math.min(
              ...places.map((was) => Math.max(Math.abs(left - was.left), Math.abs(top - was.top))),
            );
            if (off > STILL) note(name, "moved, px", off);
            const uncovered = Math.min(1, Math.max(0, (edge - left) / width));
            most = Math.max(most, opacity * uncovered);
          }
          if (most < 0.999) note(name, "faded in both places, by", 1 - most);
        }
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
      `the folded sidebar keeps ${name}: ${shared}`,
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

const ROW = ["the sidebar's button", "后退", "前进"];
const NAV = ["新建对话", "Agent", "应用中心", "搜索"];
const FOOT = ["帮助", "已归档对话", "设置"];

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
  await holdStill(page, [...ROW, ...NAV, ...FOOT, "icons_chat", "下侧栏", "右侧栏"]);
});

test("the foot's icons are reached once on the way, and a press takes the one seen", async ({
  page,
}) => {
  await conversation(page, await prepare(page, "icons_foot"));
  for (const way of ["folding", "unfolding"]) {
    const { names, pressed } = await page.evaluate(async () => {
      const foot = document.querySelector('[data-slot="sidebar-footer"]');
      const buttons = [...foot.querySelectorAll("[data-only] button")];
      document.querySelector('[data-slot="window-nav"] button').click();
      await new Promise((done) => requestAnimationFrame(done));
      const runs = document
        .getAnimations()
        .filter((run) => run.id === "fold" || run.transitionProperty === "--fold");
      for (const run of runs) {
        run.pause();
        run.currentTime = 60;
      }
      const reached = buttons.filter(
        (el) => el.tabIndex === 0 && el.closest('[aria-hidden="true"]') === null,
      );
      const edge = document.querySelector(".shell-card").getBoundingClientRect().left;
      const pressed = buttons
        .map((el) => ({ el, box: el.getBoundingClientRect() }))
        .filter(({ box }) => box.right < edge)
        .map(({ el, box }) =>
          el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
        );
      const names = reached.map((el) => el.getAttribute("aria-label"));
      for (const run of runs) run.finish();
      return { names, pressed };
    });
    expect(names, way).toEqual(FOOT);
    expect(pressed.length, way).toBeGreaterThanOrEqual(3);
    expect(pressed, way).not.toContain(false);
    await page.waitForTimeout(600);
  }
});

test("a group's folder turns in one step, at full strength", async ({ page }) => {
  await conversation(page, await prepare(page, "icons_folder"));
  const row = page.locator("[data-session-group-head] button[aria-expanded]").first();
  await expect.poll(() => row.evaluate((row) => window.__icons.strength(row))).toBe(1);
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
  await holdStill(page, [...ROW, ...NAV, ...FOOT, "icons_agents"]);
});

test("Settings", async ({ page }) => {
  test.setTimeout(120_000);
  await prepare(page, "icons_settings");
  await page.goto(`${BASE}/settings/general`);
  await expect(page.locator('nav a[href="/settings/appearance"]').first()).toBeVisible();
  await holdStill(page, [...ROW, "返回应用", "账户", "外观"]);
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
  await holdStill(page, [...ROW, ...FOOT, "概览", "全员频道", "Folding CEO", "icons_company"]);
});
