/**
 * Settings › Agent access, against the real server.
 *
 * - Given the list, the arrow keys and a click anywhere in a column choose the default, and the
 *   server's new conversations start with it.
 * - Given a default that lets more through, it is asked first: Cancel changes nothing.
 * - Given a phone's width, the defaults stand above the list, which shows the chosen one alone.
 * - Given a member, the list has the one column that holds for them and nothing to choose.
 */
import { test, expect, request } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionUser } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MEMBER = "accessmember";

test.use({
  viewport: { width: 1280, height: 900 },
  contextOptions: { reducedMotion: "reduce" },
});
test.describe.configure({ mode: "serial" });

/** What the sandbox's settings held before, put back at the end. */
let before;
let admin;

const sandboxOf = async () => {
  const res = await admin.get(`${BASE}/api/admin/plugin-config`);
  return (await res.json()).plugins.find((entry) => entry.name === "sandbox").values;
};
const save = async (values) => {
  const res = await admin.put(`${BASE}/api/admin/plugin-config`, {
    data: { name: "sandbox", values },
  });
  expect(res.ok()).toBe(true);
};

test.beforeAll(async () => {
  admin = await request.newContext();
  await login(admin, ADMIN_ID, ADMIN_PASSWORD);
  const { enabled, defaultPreset } = await sandboxOf();
  before = { enabled, defaultPreset };
});
test.afterAll(async () => {
  await save(before);
  await admin.dispose();
});

async function open(page, as = ADMIN_ID, password = ADMIN_PASSWORD) {
  await login(page.request, as, password);
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.goto(`${BASE}/settings/access`);
  await expect(page.locator("h1").first()).toBeVisible();
}

const card = (page) => page.locator('[data-settings-anchor="access-permissions"]');
const heads = (page) => card(page).getByRole("table").getByRole("radio");
const level = (page, name) => card(page).getByRole("radio", { name, exact: true });

test("a default is chosen by its column, and by the arrow keys", async ({ page }) => {
  await save({ enabled: true, defaultPreset: "always-ask" });
  await open(page);
  await expect(heads(page)).toHaveCount(4);
  await expect(level(page, "每次询问")).toBeChecked();

  // Less than before: from full access's neighbour to read only, by a cell far below the head.
  await save({ enabled: true, defaultPreset: "full-access" });
  await page.reload();
  await expect(level(page, "完全访问")).toBeChecked();
  const row = card(page).getByRole("row", { name: /运行命令/ });
  await row.getByRole("cell").nth(1).click();
  await expect(level(page, "每次询问")).toBeChecked();
  await expect.poll(async () => (await sandboxOf()).defaultPreset).toBe("always-ask");

  await level(page, "每次询问").focus();
  await page.keyboard.press("ArrowLeft");
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("不再先问你：读取工作区的文件");
  await ask.getByRole("button", { name: "取消" }).click();
  await expect(ask).toBeHidden();
  await expect(level(page, "每次询问")).toBeChecked();
  expect((await sandboxOf()).defaultPreset).toBe("always-ask");

  await level(page, "完全访问").click();
  await ask.getByRole("button", { name: "改为完全访问" }).click();
  await expect(level(page, "完全访问")).toBeChecked();
  await expect.poll(async () => (await sandboxOf()).defaultPreset).toBe("full-access");
});

for (const late of ["/api/admin/plugin-config", "/api/projects"])
  test(`a link to a row under the permissions waits for it, with ${late} late`, async ({
    page,
  }) => {
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang: "zh" });
    const socket = await watchSocket(page);
    const { promise: held, resolve: release } = Promise.withResolvers();
    socket.answerLate(
      (call) => call.method === "GET" && call.path.startsWith(late),
      () => held,
    );
    await page.goto(`${BASE}/settings/access#browser-paired`);
    const row = page.locator('[data-settings-anchor="browser-paired"]');
    await expect(row).toBeAttached();
    await expect(row).toBeHidden();
    await expect(row).not.toHaveAttribute("data-highlight");
    release();
    await expect(row.getByRole("button", { name: "连接" })).toBeFocused();
    await expect(row).toBeInViewport({ ratio: 1 });
  });

test("the list on a phone shows the chosen default alone", async ({ page }) => {
  await save({ enabled: true, defaultPreset: "always-ask" });
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  const list = card(page).getByRole("table");
  await expect(list).toHaveCount(1);
  await expect(list.getByRole("radio")).toHaveCount(0);
  await expect(card(page).getByRole("radio")).toHaveCount(4);
  await expect(list.getByRole("cell", { name: "先问" })).toHaveCount(6);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a member reads what holds for them, and has nothing to choose", async ({ page }) => {
  await save({ enabled: true, defaultPreset: "always-ask" });
  await provisionUser(MEMBER, ADMIN_PASSWORD);
  await open(page, MEMBER);
  await expect(card(page).getByRole("table")).toHaveCount(1);
  await expect(card(page).getByRole("columnheader", { name: "每次询问" })).toBeVisible();
  await expect(card(page).getByRole("radio")).toHaveCount(0);
  await expect(card(page)).toContainText("由管理员决定");
  const res = await page.request.put(`${BASE}/api/admin/plugin-config`, {
    data: { name: "sandbox", values: { enabled: false } },
  });
  expect(res.status()).toBe(403);
});
