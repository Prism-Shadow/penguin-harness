/**
 * How the App Center's cards are laid out (/apps), in a real browser: what jsdom cannot measure.
 *
 * Given a member whose Agent has apps with names too long for a card, one of them failing to load,
 * When the page shows them wide, on a phone, and at the largest text,
 * Then the cards stand apart, and every name stays in its card in at most two lines, clear of the mark in the corner, and
 *   hovering a cut name shows it whole;
 * and the cards stand under a section's rule with the section's gap, in the middle of the page
 *   beside its scrollbar, with icons that grow with the text;
 * and a folder of many apps scrolls inside the window, its corners following its cards';
 * and hovering and pressing a card each look different from rest and from each other, and a card
 *   let go of after a drag is at rest;
 * and a card in the hand is drawn alone, at its own size, under the pointer; its place is empty and
 *   goes where a drop would put it, the others make room, and letting go moves none of them again;
 *   Escape changes nothing; held at the window's lower edge the page scrolls;
 * and the header's More tooltip is gone while its menu is open;
 * and what is typed into a dialog that a menu's key opened goes into its field, also once the menu
 *   has faded, though a card behind it had the focus before.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { zip } from "./workbench-zip.mjs";

const BASE = process.env.BASE_URL;
const U = "cardsuser";
const P = "password123";

/** id → name. The names a card has to hold: long Chinese, long English, one word wider than it. */
const NAMED = {
  "a-board": "跨部门项目进度跟踪看板",
  "b-visual": "企业级数据可视化分析平台",
  "c-approval": "国家发展项目审批全流程可视化监管平台与多币种对账系统",
  "d-word": "Supercalifragilisticexpialidocious-Reconciliation",
  "e-english": "Quarterly Revenue Forecasting and Reconciliation Dashboard",
  "f-mixed": "季度营收预测 与 Kubernetes-Observability-Workspace",
};
/** Its workbench throws, so its card wears the warning mark beside its name. */
const BROKEN = "c-approval";
const PLAIN = Array.from({ length: 12 }, (_, i) => `plain-${i + 1}`);
const FOLDER = "many";

const app = (id, title) => ({
  [`${id}/package.json`]: JSON.stringify({
    name: id,
    version: "1.0.0",
    type: "module",
    penguin: {
      appCenter: { show: true, icon: "rocket", iconHue: "teal" },
      modules: [
        {
          name: "Workbench",
          requires: { host: { iface: "@prismshadow/penguin-server#WorkbenchHost", from: "Host" } },
          provides: { main: "@prismshadow/penguin-server#WorkbenchMain" },
          contributes: {
            "WebModule.sessionTabs": [
              {
                id: `${id}.main`,
                key: "main",
                title,
                renderer: { iframe: { src: "ui/index.html" } },
              },
            ],
          },
        },
      ],
    },
  }),
  [`${id}/index.ts`]: `import type { WorkbenchPackage } from "@prismshadow/penguin-server/plugin";
export default {
  modules: { Workbench: { create() { ${id === BROKEN ? 'throw new Error("broken");' : ""} return { api: { main: { async handle() { return { body: null }; } } } }; } } },
} satisfies WorkbenchPackage;
`,
  [`${id}/ui/index.html`]: "<!doctype html><title>App</title>",
});

const projectOf = async (page) => {
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  return `${BASE}/api/projects/${projects[0].projectId}`;
};

/** The arrangement every case may start from: the folder, then the named apps in their order. */
async function arrange(page) {
  const items = [
    {
      type: "folder",
      id: FOLDER,
      name: "很多应用",
      apps: PLAIN.map((id) => `default_agent/${id}`),
    },
    ...Object.keys(NAMED).map((id) => ({ type: "app", app: `default_agent/${id}` })),
  ];
  const kept = await page.request.put(`${await projectOf(page)}/app-center/layout`, {
    data: { layout: { v: 1, items } },
  });
  expect(kept.ok(), await kept.text()).toBeTruthy();
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await browser.newPage();
  await provisionAndLogin(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "zh", themeMode: "light" });
  const project = await projectOf(page);
  const names = { ...NAMED, ...Object.fromEntries(PLAIN.map((id) => [id, id])) };
  for (const [id, title] of Object.entries(names)) {
    const made = await page.request.post(`${project}/agents/default_agent/workbenches/archive`, {
      data: { overwrite: true, dataBase64: zip(app(id, title)).toString("base64") },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
  }
  await arrange(page);
  // The broken one is asked for once, so the list knows it failed.
  await page.request.get(`${project}/agents/default_agent/workbenches`);
  await page.close();
});

const card = (page, id) => page.locator(`li[data-app="default_agent/${id}"] > button`);

async function open(page, { width = 1600, height = 1000, textSize = "m", path = "/apps" } = {}) {
  await provisionAndLogin(page.request, U, P);
  await setAccountPrefs(page.request, { textSize });
  await page.setViewportSize({ width, height });
  await page.goto(`${BASE}${path}`);
  await expect(card(page, "a-board")).toBeVisible({ timeout: 60_000 });
  await expect(
    page.locator(`li[data-app="default_agent/${BROKEN}"][data-build="failed"]`),
  ).toBeVisible();
  const root = { m: "16px", xl: "20px" }[textSize];
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
    .toBe(root);
  await page.evaluate(() => document.fonts.ready);
}

const rect = (locator) =>
  locator.evaluate((el) => {
    const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
    return { left, top, right, bottom, width, height };
  });

for (const [width, textSize] of [
  [1600, "m"],
  [390, "m"],
  [390, "xl"],
  [320, "xl"],
])
  test(`names stay in their cards at ${width} px, text ${textSize}`, async ({ page }) => {
    await open(page, { width, textSize });
    const faults = await page.evaluate((ids) => {
      const faults = [];
      const boxes = [...document.querySelectorAll(".pk-destination-card")].map((el) =>
        el.getBoundingClientRect(),
      );
      for (const a of boxes)
        for (const b of boxes)
          if (
            a !== b &&
            a.left < b.right + 8 &&
            b.left < a.right + 8 &&
            a.top < b.bottom + 8 &&
            b.top < a.bottom + 8
          )
            faults.push(`cards touch at ${Math.round(a.left)}, ${Math.round(a.top)}`);
      for (const id of ids) {
        const card = document.querySelector(`li[data-app="default_agent/${id}"] > button`);
        const title = card.querySelector('[data-slot="destination-card-title"]');
        const mark = card.querySelector("[data-tile-badge]");
        const box = card.getBoundingClientRect();
        const range = document.createRange();
        range.selectNodeContents(title);
        const shown = title.getBoundingClientRect();
        // The lines a reader sees: those inside the title's own box, which cuts the rest.
        const lines = [...range.getClientRects()].filter(
          (r) => r.width > 0 && r.top < shown.bottom - 1,
        );
        if (new Set(lines.map((r) => Math.round(r.top))).size > 2)
          faults.push(`${id}: more than two lines`);
        if (Math.max(...lines.map((r) => r.right)) > box.right - 8)
          faults.push(`${id}: past the card's edge`);
        if (title.scrollWidth > title.clientWidth) faults.push(`${id}: cut without an ellipsis`);
        if (mark) {
          const m = mark.getBoundingClientRect();
          if (
            lines.some(
              (r) => r.right > m.left && r.left < m.right && r.bottom > m.top && r.top < m.bottom,
            )
          )
            faults.push(`${id}: over the mark`);
        }
      }
      return faults;
    }, Object.keys(NAMED));
    expect(faults).toEqual([]);
  });

test("a cut name shows whole on hover, wherever on the card the pointer rests; a whole one shows nothing", async ({
  page,
}) => {
  await open(page);
  await card(page, "e-english").locator(".pk-app-icon").hover();
  const tip = page.locator('[data-slot="tooltip-content"]');
  await expect(tip).toHaveText(NAMED["e-english"]);
  await card(page, "a-board").hover();
  await page.waitForTimeout(700);
  await expect(tip).toHaveCount(0);
  // A failed app's hint names the app already: one hint, not two.
  await card(page, BROKEN).hover();
  await expect(tip).toHaveCount(1);
  await expect(tip).toContainText(NAMED[BROKEN]);
});

test("the cards stand under the rule with the section's gap, in the middle of the page", async ({
  page,
}) => {
  await open(page, { height: 700 });
  await card(page, "a-board").click();
  await expect(page).toHaveURL(/app=/);
  await page.goBack();
  const heads = page.locator('[data-app-center-scroll] [data-slot="section-header"]');
  await expect(heads).toHaveCount(2);
  const grids = page.locator('[data-app-center-scroll] [data-slot="destination-grid"]');
  const gap = async (i) => (await rect(grids.nth(i))).top - (await rect(heads.nth(i))).bottom;
  expect(await gap(0)).toBeGreaterThan(8);
  expect(await gap(1)).toBeCloseTo(await gap(0), 0);
  // Beside its scrollbar, the page still has as much room on the one side as on the other.
  const page_ = await rect(page.locator("[data-app-center-scroll]"));
  const grid = await rect(grids.nth(1));
  expect(Math.abs(grid.left - page_.left - (page_.right - grid.right))).toBeLessThanOrEqual(1);
});

test("icons grow with the text", async ({ page, browser }) => {
  const size = async (textSize) => {
    const context = await browser.newContext({ locale: "zh-CN" });
    const p = await context.newPage();
    await open(p, { textSize });
    const icon = await rect(card(p, "a-board").locator(".pk-app-icon"));
    const mini = await rect(p.locator(`li[data-folder="${FOLDER}"] .pk-app-icon`).first());
    const root = await p.evaluate(() =>
      parseFloat(getComputedStyle(document.documentElement).fontSize),
    );
    await context.close();
    return { icon: icon.width / root, mini: mini.width / root };
  };
  const [m, xl] = [await size("m"), await size("xl")];
  expect(xl.icon).toBeCloseTo(m.icon, 1);
  expect(xl.mini).toBeCloseTo(m.mini, 1);
});

for (const [width, height, textSize] of [
  [1600, 700, "xl"],
  [1280, 600, "m"],
  [390, 700, "m"],
])
  test(`a folder of many apps scrolls inside a ${width}x${height} window, text ${textSize}`, async ({
    page,
  }) => {
    await open(page, { width, height, textSize });
    await page.locator(`li[data-folder="${FOLDER}"] > button`).click();
    const panel = page.locator(`#app-center-folder-${FOLDER}`);
    const last = panel.locator(`li[data-app="default_agent/${PLAIN.at(-1)}"]`);
    await expect(last).toBeAttached();
    await page.waitForTimeout(400);
    const box = await rect(panel);
    expect(box.top).toBeGreaterThanOrEqual(0);
    expect(box.bottom).toBeLessThanOrEqual(height);
    expect(box.left).toBeGreaterThanOrEqual(0);
    expect(box.right).toBeLessThanOrEqual(width);
    const title = await rect(panel.locator('[data-slot="popover-title"]'));
    await page.mouse.move(box.left + box.width / 2, box.top + box.height * 0.7);
    await page.mouse.wheel(0, 4000);
    await expect.poll(async () => (await rect(last)).bottom).toBeLessThanOrEqual(box.bottom);
    // The folder's name stays where it is while its apps move under it.
    expect((await rect(panel.locator('[data-slot="popover-title"]'))).top).toBeCloseTo(
      title.top,
      0,
    );
    // The panel's corner runs round its cards' corner at the same distance everywhere.
    const corner = (locator) =>
      locator.evaluate((el) => parseFloat(getComputedStyle(el).borderTopLeftRadius));
    const tile = panel.locator("li > button").first();
    const inset = (await rect(tile)).left - box.left;
    expect(Math.abs((await corner(panel)) - (await corner(tile)) - inset)).toBeLessThanOrEqual(1.5);
  });

/** A card's colour just beside its icon, where the icon's light falls, as the screen has it. */
async function fill(page, id) {
  const box = await rect(card(page, id).locator(".pk-app-icon"));
  const png = await page.screenshot({
    clip: { x: Math.round(box.right + 10), y: Math.round(box.top + 20), width: 4, height: 4 },
  });
  return page.evaluate(async (data) => {
    const image = await createImageBitmap(
      await (await fetch(`data:image/png;base64,${data}`)).blob(),
    );
    const canvas = new OffscreenCanvas(1, 1).getContext("2d");
    canvas.drawImage(image, 0, 0);
    const [r, g, b] = canvas.getImageData(0, 0, 1, 1).data;
    return (r + g + b) / 3;
  }, png.toString("base64"));
}

for (const themeMode of ["light", "dark"])
  test(`a card at rest, under the pointer and pressed are three looks (${themeMode})`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: themeMode });
    await provisionAndLogin(page.request, U, P);
    await setAccountPrefs(page.request, { themeMode });
    await open(page);
    const settle = () => page.waitForTimeout(350);
    await page.mouse.move(2, 500);
    await settle();
    const rest = await fill(page, "a-board");
    await card(page, "a-board").hover();
    await settle();
    const hover = await fill(page, "a-board");
    await page.mouse.down();
    await settle();
    const press = await fill(page, "a-board");
    await page.mouse.move(2, 500);
    await page.mouse.up();
    await setAccountPrefs(page.request, { themeMode: "light" });
    // Steps a reader can tell apart side by side, on 0 to 255, and still quiet.
    for (const [a, b] of [
      [rest, hover],
      [hover, press],
      [rest, press],
    ]) {
      expect(Math.abs(a - b), `${rest} / ${hover} / ${press}`).toBeGreaterThanOrEqual(6);
      expect(Math.abs(a - b), `${rest} / ${hover} / ${press}`).toBeLessThanOrEqual(40);
    }
  });

test("a card let go of after a drag is at rest", async ({ page }) => {
  await open(page);
  const from = await rect(card(page, "a-board"));
  const to = await rect(card(page, "e-english"));
  await page.mouse.move(from.left + 60, from.top + 60);
  await page.mouse.down();
  await page.mouse.move(from.left + 80, from.top + 60, { steps: 4 });
  await page.mouse.move(to.left + 8, to.top + 60, { steps: 6 });
  await page.mouse.up();
  await page.waitForTimeout(700);
  const looks = await page.evaluate(() =>
    [...document.querySelectorAll('[data-slot="destination-grid"] > li > button')]
      .filter((el) => getComputedStyle(el).scale !== "none")
      .map((el) => el.id),
  );
  expect(looks).toEqual([]);
});

/** Where every card of the arrangement stands, by its name, in the grid's order. */
const placesOf = (page) =>
  page.locator("[data-drop-area] li[data-arranged]").evaluateAll((items) =>
    items.map((item) => {
      const { left, top } = item.getBoundingClientRect();
      const name = item.querySelector(".pk-destination-card-title").textContent;
      return [name, Math.round(left), Math.round(top)].join(" ");
    }),
  );

test("a card in the hand is drawn alone, and the others make room for it", async ({ page }) => {
  await provisionAndLogin(page.request, U, P);
  await arrange(page);
  await open(page);
  const hand = page.locator(".pk-drag-picture");
  const place = page.locator("li[data-lifted]");
  const before = await placesOf(page);
  const own = await rect(card(page, "e-english"));
  const to = await rect(card(page, "a-board"));
  const lift = async () => {
    await page.mouse.move(own.left + 60, own.top + 30);
    await page.mouse.down();
    await page.mouse.move(own.left + 70, own.top + 34, { steps: 4 });
    await expect(hand).toHaveCount(1);
  };

  await lift();
  // One card, on its own ground, with nothing of what lies beside it, where it was taken hold of.
  await expect(hand.locator(".pk-destination-card")).toHaveCount(1);
  await expect.poll(async () => (await rect(hand)).width / own.width).toBeCloseTo(1.03, 2);
  for (const x of [120, 180, 260]) {
    await page.mouse.move(own.left + x, own.top + 60);
    const now = await rect(hand);
    expect(Math.abs(now.left + 60 * 1.03 - (own.left + x))).toBeLessThan(3);
  }

  await page.keyboard.press("Escape");
  await expect(hand).toHaveCount(0);
  await expect(place).toHaveCount(0);
  await page.mouse.up();
  await expect.poll(() => placesOf(page)).toEqual(before);
  await expect(page).toHaveURL(/\/apps$/);

  await lift();
  // At once: on its way over other cards it would make room there too.
  await page.mouse.move(to.left + 10, to.top + 40);
  // The empty place is at the drop, and what stood there has moved on.
  await expect
    .poll(async () => {
      const { left, top } = await rect(place);
      return Math.abs(left - to.left) + Math.abs(top - to.top);
    })
    .toBeLessThan(1);
  await page.waitForTimeout(600);
  const roomy = (await placesOf(page)).toSorted();
  expect(roomy).not.toEqual(before.toSorted());
  await page.mouse.up();
  // From the drop on nothing but the card itself moves: every other card stands already.
  const standing = (places) => places.filter((line) => !line.startsWith(NAMED["e-english"]));
  expect(standing((await placesOf(page)).toSorted())).toEqual(standing(roomy));
  await expect(hand).toHaveCount(0);
  expect((await placesOf(page)).toSorted()).toEqual(roomy);
  const names = (await placesOf(page)).map((line) => line.replace(/ -?\d+ -?\d+$/, ""));
  expect(names.indexOf(NAMED["e-english"])).toBe(names.indexOf(NAMED["a-board"]) - 1);
  await page.getByRole("button", { name: "撤销" }).click();
  await expect.poll(() => placesOf(page)).toEqual(before);
});

test("a card held at the window's lower edge scrolls the page", async ({ page }) => {
  await open(page, { width: 700, height: 420 });
  const top = () => page.locator("[data-app-center-scroll]").evaluate((el) => el.scrollTop);
  const { left, top: at } = await rect(page.locator("[data-drop-area] li[data-arranged]").first());
  await page.mouse.move(left + 40, at + 30);
  await page.mouse.down();
  await page.mouse.move(left + 60, at + 60, { steps: 3 });
  await page.mouse.move(left + 60, 414, { steps: 5 });
  await expect.poll(top).toBeGreaterThan(150);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("the More tooltip is gone while its menu is open", async ({ page }) => {
  await open(page);
  const more = page.getByRole("main").getByRole("button", { name: "更多操作", exact: true });
  await more.hover();
  const tip = page.locator('[data-slot="tooltip-content"]');
  await expect(tip).toBeVisible();
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  // The hand rests where it pressed.
  await page.waitForTimeout(900);
  await expect(tip).toHaveCount(0);
});

for (const [what, key, name] of [
  ["a group's name", "r", "很多应用"],
  ["a new group's name", "n", "新建分组"],
])
  test(`${what} is typed into the dialog that a menu's key opened`, async ({ page }) => {
    await open(page);
    await card(page, "a-board").focus();
    const { left, top, right, bottom } = await rect(
      page.locator(`li[data-folder="${FOLDER}"] > button`),
    );
    // On the group, or on the gap between it and the next card.
    const at =
      key === "r" ? [(left + right) / 2, (top + bottom) / 2] : [right + 6, (top + bottom) / 2];
    await page.mouse.click(...at, { button: "right" });
    const menu = page.getByRole("menu");
    await expect(menu).toBeVisible();
    await page.keyboard.press(key);
    const field = page.getByRole("dialog").getByRole("textbox").first();
    await expect(field).toHaveValue(name);
    await expect(field).toBeFocused();
    await expect(menu).toHaveCount(0);
    await page.keyboard.type("Weekly");
    await expect(field).toHaveValue(/Weekly$/);
  });
