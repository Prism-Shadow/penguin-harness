/**
 * What a page has open over the window goes with that page: dialogs, menus and hints hang in the
 * document's body, which hiding the page does not reach (lib/page-overlays.ts).
 *
 * - Given a dialog a page opened, its own, one the shell draws for it, an alert dialog or one of a
 *   conversation, when its page is left, then no painted frame shows it over another page, and the
 *   page that comes takes the keyboard, Escape and the scroll at once.
 * - When the page comes back, then the dialog is there from its first frame, holds the window as
 *   before, and gives the keyboard back to what opened it once it closes.
 * - Given a menu or a picker, then it closes with its page and stays closed, also in a dialog that
 *   comes back.
 * - Given a menu was open in a dialog as its page was left, then the dialog that comes back has the
 *   keyboard, and nothing typed goes to the page behind it.
 * - Given what was typed is not saved, then leaving asks first; "keep editing" leaves the words and
 *   the caret, "discard" leaves without the dialog.
 * - Back and Forward pressed faster than a page comes end with the dialog on its own page.
 * - ⌘K leaves a page with a dialog open like any other way.
 * - Given a goal's budget field is open, then leaving saves nothing it holds. A press in the sidebar
 *   saves a finished value first, as a press beside the field does, but not an emptied field.
 * - Given a page in a conversation's dock, then its dialog goes and comes with that page.
 * - Given a phone, then the picker is a sheet, and closes with its page like the popover it stands for.
 */
import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { paintedFrames } from "./painted-frames.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** A model with this key is refused by the mock. */
const REFUSED = { provider: "custom", modelId: "claude-refused" };

let project;
let user;
const ok = async (sent) => {
  const answer = await sent;
  expect([200, 201], await answer.text()).toContain(answer.status());
  return answer.json();
};

test.beforeEach(async ({ page }) => {
  user = `overlay_${randomUUID().slice(0, 8)}`;
  await provisionAndLogin(page.request, user, "password123");
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "zh" });
  project = (await ok(page.request.get(`${BASE}/api/projects`))).projects[0].projectId;
  const at = { baseUrl: process.env.MOCK_URL, contextWindow: 200000 };
  await ok(
    page.request.put(`${BASE}/api/projects/${project}/models`, {
      data: {
        defaultModel: MODEL,
        models: [
          { ...MODEL, ...at, apiKey: "sk-mock" },
          { ...REFUSED, ...at, apiKey: "sk-auth-bad" },
        ],
      },
    }),
  );
  await page.addInitScript(paintedFrames);
});

const chat = async (page, model = MODEL) =>
  (
    await ok(
      page.request.post(`${BASE}/api/projects/${project}/agents/default_agent/sessions`, {
        data: model,
      }),
    )
  ).session.sessionId;
const pane = (page, id) => page.locator(`[data-workspace-page="${id}"][data-pane]`);
const POPUPS =
  '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], [data-slot="popover-content"]';
/** What the kit has open that can be seen. The list inside a picker is a part of it. */
const over = (page) =>
  page.evaluate((popups) => {
    const seen = (e) =>
      e.matches("[data-slot]") && e.checkVisibility() && !e.parentElement.closest(popups);
    return [...document.querySelectorAll(popups)].filter(seen).map((e) => e.dataset.slot);
  }, POPUPS);
const dialog = (page) =>
  page.locator('[role="dialog"][data-open], [role="alertdialog"][data-open]');

/**
 * Goes elsewhere with `go`, and lists each pair of popup and page that was painted on the way, with
 * the number of frames in which the page that came had none of `expected` over it.
 */
async function leave(page, go, expected, pages = "[data-workspace-page]") {
  await page.evaluate(
    ([popups, expected, pages]) => {
      window.__pairs = new Set();
      window.__bare = 0;
      const seen = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true });
      const from = document.querySelector(`${pages}[data-pane]`).dataset.workspacePage;
      window.__stop = window.__painted(() => {
        const drawn = [...document.querySelectorAll(pages)].filter(
          // A page in a dock starts out clear, with its dialog.
          (e) => e.dataset.stands !== undefined || (e.dataset.pane && e.checkVisibility()),
        );
        // While one page stands for the next, only the first is drawn.
        const front = (drawn.find((e) => e.dataset.stands !== undefined) ?? drawn[0])?.dataset
          .workspacePage;
        const open = [...document.querySelectorAll(popups)]
          .filter((e) => e.matches("[data-slot]") && seen(e))
          .map((e) => e.dataset.slot);
        for (const slot of open) window.__pairs.add(`${slot} over ${front}`);
        if (front !== from && expected && !open.includes(expected)) window.__bare += 1;
      });
    },
    [POPUPS, expected, pages],
  );
  await go();
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    window.__stop();
    return { pairs: [...window.__pairs], bare: window.__bare };
  });
}

const APPS = "catalog";
const MODELS = "app:system_agent/models";
const root = (page) => page.locator("#root");
const caret = (page) =>
  page.evaluate(() => {
    const at = document.activeElement;
    return [at.value, at.selectionStart, at.selectionEnd];
  });

/** The Models page, come to from App Center. */
async function models(page) {
  await page.goto(`${BASE}/apps`);
  await page.locator('li[data-app="system_agent/models"] > button').first().click();
  await expect(pane(page, MODELS)).toBeVisible();
  await expect(page.getByRole("button", { name: "添加 Provider" })).toBeEnabled();
}

/** App Center is on screen, and nothing of the page before holds the window. */
async function atApps(page) {
  await expect(pane(page, APPS)).toBeVisible();
  await expect.poll(() => over(page)).toEqual([]);
  // The keyboard is this page's, or nobody's yet: not that of the page before, nor of a frame of the app.
  expect(
    await page.evaluate(
      (apps) =>
        document.activeElement === document.body ||
        !!document.activeElement.closest(`[data-workspace-page="${apps}"]`),
      APPS,
    ),
  ).toBe(true);
  await expect(root(page)).not.toHaveAttribute("aria-hidden");
  expect(await page.evaluate(() => getComputedStyle(document.body).overflow)).not.toBe("hidden");
  await page.keyboard.press("Escape");
  await expect(pane(page, APPS)).toBeVisible();
}

const DIALOGS = [
  ["the page's own dialog", "dialog-content", "添加 Provider", "menuitem", /填写地址和密钥/],
  ["a dialog with the message box", "dialog-content", "添加 Provider", "menuitem", /让 AI 添加/],
  ["an alert dialog", "alert-dialog-content", "更多操作", "button", "恢复默认"],
];
for (const [kind, slot, button, role, entry] of DIALOGS)
  test(`${kind} goes and comes with its page`, async ({ page }) => {
    await models(page);
    const opener = pane(page, MODELS).getByRole("button", { name: button }).first();
    // With the keyboard: a button the mouse pressed doesn't get the focus back from its dialog.
    await opener.press("Enter");
    await page.getByRole(role, { name: entry }).press("Enter");
    await expect(dialog(page)).toBeVisible();
    await page.waitForTimeout(300);

    const gone = await leave(page, () => page.goBack());
    expect(gone.pairs.filter((pair) => !pair.endsWith(MODELS))).toEqual([]);
    await atApps(page);

    const back = await leave(page, () => page.goForward(), slot);
    expect(back).toEqual({ pairs: [`${slot} over ${MODELS}`], bare: 0 });
    await expect(root(page)).toHaveAttribute("aria-hidden", "true");
    expect(await dialog(page).evaluate((e) => e.contains(document.activeElement))).toBe(true);
    await page.keyboard.press("Escape");
    await expect(dialog(page)).toHaveCount(0);
    await expect(root(page)).not.toHaveAttribute("aria-hidden");
    await expect(opener).toBeFocused();
  });

test("the dialog a refused key opens stays on the Models page", async ({ page }) => {
  const id = await chat(page, REFUSED);
  await page.goto(`${BASE}/chat/${id}`);
  const box = pane(page, `chat:${id}`).locator("textarea").first();
  // The words the mock refuses that key for.
  await box.fill("auth dead test");
  await box.press("Enter");
  await page
    .getByRole("button", { name: /更换 key/i })
    .first()
    .click();
  await expect(dialog(page)).toBeVisible();
  await page.waitForTimeout(600);

  const gone = await leave(page, () => page.goBack());
  expect(gone.pairs.filter((pair) => !pair.endsWith(MODELS))).toEqual([]);
  await expect(pane(page, `chat:${id}`)).toBeVisible();
  // The conversation has the keyboard: what is typed now is in its message box.
  await page.keyboard.type("hello");
  await expect(box).toHaveValue("hello");
});

test("a conversation's rename dialog comes back with its words and its caret", async ({ page }) => {
  const id = await chat(page);
  await ok(page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title: "Blue harbour" } }));
  await models(page);
  await page.locator(`[data-session-id="${id}"]`).first().click();
  await pane(page, `chat:${id}`).locator("h1").first().click({ button: "right" });
  await page.getByRole("menuitem", { name: /重命名/ }).click();
  const field = dialog(page).getByRole("textbox");
  await expect(field).toBeFocused();
  await field.evaluate((e) => e.setSelectionRange(2, 6));

  const gone = await leave(page, () => page.goBack());
  expect(gone.pairs.filter((pair) => !pair.includes(id))).toEqual([]);
  await expect(pane(page, MODELS)).toBeVisible();
  const back = await leave(page, () => page.goForward(), "dialog-content");
  expect(back).toEqual({ pairs: [`dialog-content over chat:${id}`], bare: 0 });
  expect(await caret(page)).toEqual(["Blue harbour", 2, 6]);
});

test("words not saved are asked about, and kept with their caret", async ({ page }) => {
  await models(page);
  await page.getByRole("button", { name: "添加 Provider" }).first().click();
  await page.getByRole("menuitem", { name: /填写地址和密钥/ }).click();
  const field = dialog(page).getByRole("textbox").first();
  await field.fill("Blue harbour");
  await field.evaluate((e) => e.setSelectionRange(2, 6));
  await page.goBack();
  await page.getByRole("button", { name: "继续编辑" }).click();
  await expect(page.locator("[data-unsaved-prompt]")).toHaveCount(0);
  await expect(pane(page, MODELS)).toBeVisible();
  await expect.poll(() => caret(page)).toEqual(["Blue harbour", 2, 6]);

  await page.goBack();
  const discard = page.getByRole("button", { name: "放弃修改" });
  await expect(discard).toBeVisible();
  const gone = await leave(page, () => discard.click());
  expect(gone.pairs.filter((pair) => /^dialog-content over/.test(pair))).toEqual([
    `dialog-content over ${MODELS}`,
  ]);
  await atApps(page);
});

test("a menu and a picker close with their page and stay closed", async ({ page }) => {
  await models(page);
  await page.getByRole("button", { name: "默认使用" }).click();
  await page
    .locator('[data-default-row="chat"]')
    .getByRole("button", { name: /claude-4-8/ })
    .click();
  await expect.poll(() => over(page)).toContain("popover-content");
  const gone = await leave(page, () => page.goBack());
  expect(gone.pairs.filter((pair) => !pair.endsWith(MODELS))).toEqual([]);
  await atApps(page);
  // The row it stood in is back, without it.
  expect((await leave(page, () => page.goForward())).pairs).toEqual([]);
  await expect(page.locator('[data-default-row="chat"]')).toBeVisible();

  const id = await chat(page);
  await ok(page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title: "Blue harbour" } }));
  await page.locator(`[data-session-id="${id}"]`).first().click();
  await pane(page, `chat:${id}`).locator("h1").first().click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  const left = await leave(page, () => page.goBack());
  expect(left.pairs.filter((pair) => !pair.includes(id))).toEqual([]);
  expect(await over(page)).toEqual([]);
  expect((await leave(page, () => page.goForward())).pairs).toEqual([]);
});

test("a goal's budget is not saved by leaving the page", async ({ page }) => {
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "en" });
  const [there, here] = [await chat(page), await chat(page)];
  for (const [id, title] of Object.entries({ [there]: "Blue harbour", [here]: "Green hill" }))
    await ok(page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } }));
  const row = (id) => page.locator(`[data-session-id="${id}"]`).first();
  await page.goto(`${BASE}/chat/${there}`);
  await row(here).click();
  const chatHere = pane(page, `chat:${here}`);
  const budget = (name) => chatHere.getByRole("button", { name: `Budget ${name}`, exact: true });
  const field = page.getByRole("textbox", { name: "Token budget" });
  await chatHere.getByRole("button", { name: "More input options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Goal mode/ }).click();
  await budget("unlimited").click();
  await field.fill("500k");
  await field.press("Enter");
  await expect(budget("500k")).toBeVisible();

  const back = () => page.goBack();
  const palette = (pick) => async () => {
    await page.keyboard.press("ControlOrMeta+k");
    await page.keyboard.type("Blue harbour");
    const option = page.getByRole("option", { name: /Blue harbour/ }).first();
    await expect(option).toHaveAttribute("aria-selected", "true");
    await pick(option);
  };
  const byMouse = palette((option) => option.click());
  const byKey = palette(() => page.keyboard.press("Enter"));
  const sidebar = () => row(there).click();
  for (const [way, go, words, after] of [
    ["Back", back, "", "500k"],
    ["Back", back, "5", "500k"],
    ["Back", back, "5x", "500k"],
    ["⌘K and the mouse", byMouse, "", "500k"],
    ["⌘K and the mouse", byMouse, "5", "500k"],
    ["⌘K and Enter", byKey, "", "500k"],
    ["⌘K and Enter", byKey, "5", "500k"],
    ["the sidebar", sidebar, "", "500k"],
    ["the sidebar", sidebar, "5x", "500k"],
    ["the sidebar", sidebar, "750k", "750k"],
  ])
    await test.step(`"${words}", then ${way}`, async () => {
      await budget("500k").click();
      await field.fill(words);
      await go();
      await expect(pane(page, `chat:${there}`)).toBeVisible();
      await expect(field).toHaveCount(0);
      await row(here).click();
      await expect(budget(after)).toBeVisible();
      await expect(field).toHaveCount(0);
    });

  // On a page that stays, everything is as before.
  await budget("750k").click();
  await field.fill("");
  await field.press("Escape");
  await budget("750k").click();
  await field.fill("");
  await chatHere.locator("textarea").first().click();
  await expect(budget("unlimited")).toBeVisible();
});

test("the folder chooser comes back with the keyboard, also from its menu", async ({ page }) => {
  await page.goto(`${BASE}/apps`);
  await atApps(page);
  await page.locator("aside").first().getByText("新建对话", { exact: true }).click();
  const box = page.locator("main textarea").first();
  await box.click();
  await page
    .locator("main")
    .getByRole("button", { name: /, 工作区$/ })
    .click();
  const finder = page.getByRole("dialog", { name: "选择工作区文件夹" });
  // The server's made-up home has no folders, so there is no list: its room has the menu, once the
  // folder has been read.
  const room = finder.locator("[data-finder-here]");
  await expect(room).toHaveText("此文件夹为空");
  await room.click({ button: "right" });
  await expect(page.getByRole("menu")).toBeVisible();
  await leave(page, () => page.goBack());
  await leave(page, () => page.goForward(), "dialog-content");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect.poll(() => finder.evaluate((e) => e.contains(document.activeElement))).toBe(true);
  await page.keyboard.type("har");
  await expect(box).toHaveValue("");
});

test("Back and Forward faster than a page comes leave the dialog on its page", async ({ page }) => {
  await models(page);
  await page.getByRole("button", { name: "添加 Provider" }).first().click();
  await page.getByRole("menuitem", { name: /填写地址和密钥/ }).click();
  await expect(dialog(page)).toBeVisible();
  // The menu it was chosen in fades out over the same page.
  await expect(page.locator('[data-slot="dropdown-menu-content"]')).toHaveCount(0);
  const { pairs } = await leave(page, () =>
    page.evaluate(async () => {
      const frame = () => new Promise((done) => requestAnimationFrame(done));
      for (const step of [-1, 1, -1, 1]) {
        history.go(step);
        for (let i = 0; i < 4; i += 1) await frame();
      }
    }),
  );
  expect(pairs).toEqual([`dialog-content over ${MODELS}`]);
  await expect(pane(page, MODELS)).toBeVisible();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
});

test("⌘K leaves a page with a dialog open", async ({ page }) => {
  await models(page);
  await page.getByRole("button", { name: "添加 Provider" }).first().click();
  await page.getByRole("menuitem", { name: /填写地址和密钥/ }).click();
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(dialog(page)).toHaveCount(2);
  await page.keyboard.type("应用中心");
  await page
    .getByRole("option", { name: /应用中心/ })
    .first()
    .click();
  await atApps(page);
  await leave(page, () => page.goBack());
  await expect(pane(page, MODELS)).toBeVisible();
  expect(await over(page)).toEqual(["dialog-content"]);
  await expect(dialog(page)).toContainText("添加 Provider");
});

test("the dialog of a page in a dock goes and comes with that page", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const id = await chat(page);
  await page.goto(`${BASE}/chat/${id}`);
  await pane(page, `chat:${id}`).getByTestId("dock-toggle-right").click();
  const dock = page.getByTestId("dock").filter({ visible: true });
  await dock.getByRole("button", { name: /^应用中心/ }).click();
  await pane(page, APPS).locator('li[data-app="system_agent/models"] > button').first().click();
  await pane(page, MODELS).getByRole("button", { name: "更多操作", exact: true }).click();
  await page.getByRole("button", { name: "添加 Provider" }).click();
  await page.getByRole("menuitem", { name: /填写地址和密钥/ }).click();
  await expect(dialog(page)).toBeVisible();
  await page.waitForTimeout(300);

  const docked = '[data-workspace-page]:not([data-workspace-page^="chat:"])';
  const gone = await leave(page, () => page.goBack(), undefined, docked);
  expect(gone.pairs.filter((pair) => !pair.endsWith(MODELS))).toEqual([]);
  await expect(pane(page, `chat:${id}`)).toBeVisible();
  await atApps(page);
  const back = await leave(page, () => page.goForward(), "dialog-content", docked);
  expect(back).toEqual({ pairs: [`dialog-content over ${MODELS}`], bare: 0 });
});

test("a phone's picker closes with its page", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const id = await chat(page);
  await page.goto(`${BASE}/apps`);
  await expect(pane(page, APPS)).toBeVisible();
  await page.getByRole("banner").getByRole("button").first().click();
  await page.locator(`[data-session-id="${id}"]`).first().click();
  await pane(page, `chat:${id}`)
    .getByRole("button", { name: /选择模型$/ })
    .first()
    .click();
  await expect.poll(() => over(page)).toEqual(["sheet-content"]);
  await page.waitForTimeout(300);
  const gone = await leave(page, () => page.goBack());
  expect(gone.pairs.filter((pair) => pair.endsWith(APPS))).toEqual([]);
  await atApps(page);
  expect((await leave(page, () => page.goForward())).pairs).toEqual([]);
});
