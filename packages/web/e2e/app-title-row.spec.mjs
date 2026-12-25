/**
 * An app's title and buttons on the window's top row, for the apps whose page says them
 * (lib/frame-title.ts).
 *
 * - Given the desktop window, when AI PPT, Image Studio or Support is opened, then its title and its
 *   buttons stand on the row, as every page's do, its own header takes no room, and nothing at the
 *   row's end moves as the sidebar folds.
 * - And a button opens the app's dialog, behind which the row is off, and has the focus again after
 *   it; a menu opens under its button, by hand and by key, and Escape closes it.
 * - And the row follows the page: another view, a button that is off, comes, goes or says something
 *   else; a press reaches the button that was pressed or none.
 * - And until the page is there, or if it never comes, the row says the app's name where the title
 *   will stand, and nothing else before.
 * - And a control of any size stands inside the row, at the largest text as well.
 * - And a page that says nothing keeps its header, as every page does on a phone.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { foldSidebar, standInBridge } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const HEADERS = ".bar, .file-header, body > header, .page-header";

test.use({ viewport: { width: 1440, height: 860 }, locale: "zh-CN" });
// The deck editor takes its time on a busy machine.
test.describe.configure({ timeout: 240_000 });

async function open(page, app, textSize = "m") {
  await page.addInitScript(standInBridge, "darwin");
  // The support desk belongs to the Agent of the first project, the administrator's.
  if (app === "support") await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  else await provisionAndLogin(page.request, "title_row", "password123");
  await setAccountPrefs(page.request, {
    initialPasswordBannerDismissed: true,
    lang: "zh",
    textSize,
  });
  const agent = app === "support" ? "penguin_support" : "default_agent";
  await page.goto(`${BASE}/apps?app=${agent}%2F${app}`);
  const row = page.locator('[data-slot="page-bar-row"]').filter({ visible: true });
  const frame = page.frameLocator("[data-window]:not([inert]) iframe");
  return { row, frame };
}

/** Opens a new deck in the editor, whose header has a menu. */
async function deck(page) {
  const { row, frame } = await open(page, "slides");
  await frame.locator("#start-blank").click({ timeout: 60_000 });
  await frame.locator("#create-name").fill("Harbour plan");
  await frame.locator("#create-form [type=submit]").click();
  await expect(row.locator("h1")).toContainText("Harbour plan", { timeout: 30_000 });
  const file = row.getByRole("button", { name: "文件", exact: true });
  return { row, frame, file, menu: page.getByRole("menu") };
}

for (const [app, title, action] of [
  ["slides", "AI PPT", (row) => row.getByRole("button", { name: "导入演示文稿…" })],
  // It has buttons once there is a picture (image-studio.spec.mjs); before, the title alone.
  ["images", "图像工作室", (row) => row.locator("h1")],
  // With no question yet, the page is the question box itself, and the row has only its title.
  ["support", "客服工作台", (row) => row.locator("h1")],
]) {
  test(`${app}: the title and its actions stand on the row, open and folded`, async ({ page }) => {
    const { row, frame } = await open(page, app);
    await expect(action(row)).toBeVisible({ timeout: 60_000 });
    await expect(row.locator("h1")).toHaveText(title);
    await expect(frame.locator(HEADERS).filter({ visible: true })).toHaveCount(0);
    const ends = () =>
      row.locator('[data-slot="page-header-actions"] > *').evaluateAll((els) =>
        els.map((el) => {
          const { left, right, top } = el.getBoundingClientRect();
          return [left, right, top].map(Math.round);
        }),
      );
    await foldSidebar(page, false);
    const was = await ends();
    const top = (await row.locator("h1").boundingBox()).y;
    await foldSidebar(page, true);
    expect(await ends()).toEqual(was);
    expect((await row.locator("h1").boundingBox()).y).toBeCloseTo(top, 0);
  });
}

for (const textSize of ["m", "xl"]) {
  test(`what an app or a plugin puts on the row has the row's size, text ${textSize}`, async ({
    page,
  }) => {
    const { row } = await open(page, "slides", textSize);
    await expect(row.getByRole("button", { name: "导入演示文稿…" })).toBeVisible({
      timeout: 60_000,
    });
    const boxes = await row.evaluate((el) => {
      // As a plugin may draw them itself: a button and a list of a form's size.
      const own = el.querySelector('[data-slot="page-header-actions"]');
      for (const name of ["button", "select"]) {
        const part = own.appendChild(document.createElement(name));
        part.textContent = "Own";
        part.style.cssText = "height: 3rem; min-height: 2.5rem; padding: 0.75rem";
      }
      const { top, bottom } = el.getBoundingClientRect();
      return [...own.querySelectorAll("button, select")].map((part) => {
        const box = part.getBoundingClientRect();
        return { above: box.top - top, below: bottom - box.bottom };
      });
    });
    expect(boxes.length).toBeGreaterThanOrEqual(3);
    for (const { above, below } of boxes) {
      expect(above, "clear of the window's edge").toBeGreaterThanOrEqual(2);
      expect(below, "clear of the card").toBeGreaterThanOrEqual(2);
    }
  });
}

test("a menu of the app's opens under its button on the row, by hand and by key", async ({
  page,
}) => {
  const { row, frame, file, menu } = await deck(page);
  const shown = menu.filter({ visible: true });
  await file.focus();
  await page.keyboard.press("Enter");
  await expect(shown).toHaveCount(1);
  const [button, list] = [await file.boundingBox(), await shown.boundingBox()];
  expect(list.y).toBeGreaterThanOrEqual(button.y + button.height);
  expect(list.y - button.y - button.height).toBeLessThan(12);
  const items = shown.getByRole("menuitem");
  await expect(items).toHaveCount(6);
  await expect(items.nth(0)).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(shown).toHaveCount(0);
  await expect(file).toBeFocused();
  // An entry's dialog takes the focus; after it the button has it.
  await file.click();
  await items.nth(3).click();
  const dialog = frame.locator("dialog[open]");
  await expect(dialog).toHaveCount(1);
  await expect(shown).toHaveCount(0);
  await expect(file).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(file).toBeFocused();
  // A press elsewhere closes it, also in the page.
  for (const away of [row.locator("h1"), frame.locator("#editor"), file]) {
    await file.click();
    await expect(shown).toHaveCount(1);
    const { x, y, width, height } = await away.boundingBox();
    await page.mouse.click(x + width / 2, y + height / 2);
    await expect(shown).toHaveCount(0);
  }
});

test("Cmd+S saves the deck with the focus on the row and after a menu's entry", async ({
  page,
}) => {
  const { row, frame, file, menu } = await deck(page);
  // Hears the key after the page has: only one the page did not take.
  await page.evaluate(() => {
    window.missed = 0;
    window.addEventListener("keydown", (event) => (window.missed += event.key === "s"), true);
  });
  const missed = () => page.evaluate(() => window.missed);
  const rail = row.getByRole("button", { name: "AI 对话" });
  await rail.click();
  await expect(rail).toBeFocused();
  await page.keyboard.press("Meta+s");
  expect(await missed(), "on a button of the row").toBe(0);
  await file.click();
  await menu.filter({ visible: true }).getByRole("menuitem").nth(2).click();
  await expect(menu.filter({ visible: true })).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => document.activeElement.localName)).toBe("iframe");
  await page.keyboard.press("Meta+s");
  expect(await missed(), "after an entry picked by mouse").toBe(0);
  // In the list of decks there is nothing to save.
  await row.getByRole("button").first().click();
  await expect(frame.locator("#start-blank")).toBeVisible();
  await page.keyboard.press("Meta+s");
  expect(await missed(), "on the start page").toBe(1);
});

test("the row follows the page as it changes", async ({ page }) => {
  const { row, frame, file } = await deck(page);
  const own = frame.locator("#file-button");
  await own.evaluate((el) => (el.disabled = true));
  await expect(file).toBeDisabled();
  await own.evaluate((el) => (el.disabled = false));
  await expect(file).toBeEnabled();
  await own.evaluate((el) => el.append(" of this deck"));
  await expect(row.getByRole("button", { name: /of this deck/ })).toBeVisible();
  // Its buttons that stay pressed, and the way back to another view.
  const rail = row.getByRole("button", { name: "AI 对话" });
  await expect(rail).toHaveAttribute("aria-pressed", "true");
  await rail.click();
  await expect(rail).toHaveAttribute("aria-pressed", "false");
  await expect(frame.locator("#rail")).toBeHidden();
  // The way back stands before the title in both states of the sidebar.
  const back = row.getByRole("button").first();
  for (const folded of [true, false]) {
    await foldSidebar(page, folded);
    const [{ x, width }, title] = [await back.boundingBox(), await row.locator("h1").boundingBox()];
    expect(title.x - x - width, folded ? "folded" : "open").toBeGreaterThanOrEqual(0);
    expect(title.x - x - width).toBeLessThan(24);
  }
  await back.click();
  await expect(row.locator("h1")).toHaveText("AI PPT");
  await expect(row.getByRole("button")).toHaveCount(1);
  await expect(frame.locator("h1").filter({ visible: true })).toHaveCount(0);
});

/** Opens a page of the test's own in the window of an app that uses the row. */
async function own(page, body) {
  const html = `<!doctype html><html lang="en"><style>:root[data-title-row] header{display:none}</style><body>${body}</body></html>`;
  await page.route(/\/workbenches\/slides\/ui\/(index\.html)?(\?.*)?$/, (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  return open(page, "slides");
}

test("a button of the row opens the app's dialog and has the focus again after it", async ({
  page,
}) => {
  // With the helper the built-in apps say their row with.
  const { row, frame } = await own(
    page,
    `<header id="bar"><h1>Board</h1><button id="create">New card</button></header>
    <dialog><textarea></textarea></dialog>
    <script type="module">
      import { pressable, titleRow } from "./title-row.js";
      const create = document.getElementById("create");
      create.onclick = () => document.querySelector("dialog").showModal();
      titleRow([document.getElementById("bar")], () => ({
        title: "Board",
        buttons: [pressable("create")],
      }));
    </script>`,
  );
  const create = row.getByRole("button", { name: "New card" });
  await expect(create).toBeVisible({ timeout: 60_000 });
  await create.focus();
  await page.keyboard.press("Enter");
  const dialog = frame.locator("dialog[open]");
  await expect(dialog).toHaveCount(1);
  await expect(create).toBeDisabled();
  await page.keyboard.type("Tide");
  await expect(dialog.locator("textarea")).toHaveValue("Tide");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(create).toBeFocused();
});

test("a page that says nothing keeps its header", async ({ page }) => {
  const { row, frame } = await own(
    page,
    "<header><h1>Board</h1><button>Open</button></header><main>All of it</main>",
  );
  await expect(frame.getByRole("heading", { name: "Board" })).toBeVisible({ timeout: 60_000 });
  await expect(row.locator("h1")).toHaveText("AI PPT");
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(frame.locator("html")).not.toHaveAttribute("data-title-row");
});

test("a press reaches the button that was pressed or none, and the row can be given back", async ({
  page,
}) => {
  const { row, frame } = await own(
    page,
    `<header><h1>Board</h1></header><main></main>
    <script>
      const say = (row) => parent.postMessage({ type: "penguin:title-row", row }, location.origin);
      const views = {
        start: { title: "Board", buttons: [{ id: "open", label: "Open" }, { id: "delete", label: "Delete" }] },
        open: { title: "Board", buttons: [{ id: "delete", label: "Delete" }, { id: "edit", label: "Edit" }] },
        edit: { title: "Tides", buttons: [{ id: "save", label: "Save" }, { id: "cancel", label: "Cancel" }] },
        cancel: null,
      };
      addEventListener("message", ({ source, data }) => {
        if (source !== parent || data?.type !== "penguin:title-row-press") return;
        document.querySelector("main").append(data.id + " ");
        if (data.id in views) say(views[data.id]);
      });
      say(views.start);
    </script>`,
  );
  const button = (name) => row.getByRole("button", { name, exact: true });
  await expect(button("Open")).toBeVisible({ timeout: 60_000 });
  await expect(frame.getByRole("heading", { name: "Board" })).toBeHidden();
  await button("Open").focus();
  await page.keyboard.press("Enter");
  await expect(button("Open")).toHaveCount(0);
  await page.keyboard.press("Enter");
  await button("Edit").click();
  await expect(row.locator("h1")).toHaveText("Tides");
  await expect(row.getByRole("button")).toHaveText(["Save", "Cancel"]);
  await button("Cancel").click();
  await expect(frame.locator("main")).toHaveText("open edit cancel");
  await expect(row.locator("h1")).toHaveText("AI PPT");
  await expect(row.getByRole("button")).toHaveCount(0);
  await expect(frame.getByRole("heading", { name: "Board" })).toBeVisible();
});

for (const [when, answer] of [
  // Later than the time after which the frame is shown as it is.
  ["late", (route) => setTimeout(() => void route.continue().catch(() => {}), 5000)],
  ["never", () => {}],
]) {
  test(`an app that answers ${when}: its name stands on the row, and stays`, async ({ page }) => {
    await page.route(/\/workbenches\/slides\/ui\/(index\.html)?(\?.*)?$/, answer);
    const { row } = await open(page, "slides");
    await expect(row.locator("h1")).toBeVisible({ timeout: 60_000 });
    const names = await page.evaluate(async () => {
      const seen = new Set();
      const until = performance.now() + 9000;
      while (performance.now() < until) {
        for (const el of document.querySelectorAll('[data-slot="page-bar-row"] h1'))
          if (el.checkVisibility()) {
            const { x, y } = el.getBoundingClientRect();
            seen.add(`${el.textContent} ${Math.round(x)} ${Math.round(y)}`);
          }
        await new Promise((done) => requestAnimationFrame(done));
      }
      return [...seen];
    });
    expect(names).toHaveLength(1);
    expect(names[0]).toMatch(/^AI PPT /);
    await expect(row.getByRole("button", { name: "导入演示文稿…" })).toHaveCount(
      when === "late" ? 1 : 0,
    );
  });
}

test("on a phone the page shows its own header", async ({ page }) => {
  const { row, frame } = await open(page, "slides");
  await expect(row.locator("h1")).toHaveText("AI PPT", { timeout: 60_000 });
  await page.setViewportSize({ width: 390, height: 800 });
  await page.reload();
  await expect(frame.locator("#start-title")).toBeVisible({ timeout: 60_000 });
  await expect(frame.locator("html")).not.toHaveAttribute("data-title-row");
});
