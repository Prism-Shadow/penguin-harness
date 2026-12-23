/**
 * The search palette, end to end in the real app (components/palette, web-app/palette).
 *
 * - ⌘K / Ctrl+K opens it on All; the field is a combobox whose highlighted row is named by
 *   `aria-activedescendant`; ⌘⇧P opens it on Commands.
 * - Tab walks every filter tab, and each tab finds its own source's rows: a conversation by its
 *   title, an Agent by its description, a workspace folder and a file in it, a system app, a
 *   command, a settings row.
 * - With nothing typed Enter opens the last conversation, or the one before it when that is open.
 * - The prefixes `>`, `@` and `#` narrow to Commands, Agents and Conversations.
 * - Enter on an Agent opens a new chat with it; ⌘Enter opens its page instead.
 * - An answer that lands late joins below the lit row, and Enter opens that row.
 * - While an input method composes a word the list stands; the word is searched once confirmed.
 * - Escape closes the panel and gives focus back to where it was.
 * - One left edge runs down the panel, no tab is cut for a hint in either language, and on a phone
 *   the tab strip shows that it goes on, with a placeholder that fits.
 *
 * Standalone spec: it registers its own user (which auto-provisions a default Project), an Agent,
 * a workspace folder on disk and two conversations, one of them in that folder.
 */
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const U = "paletteuser";
const P = "password123";
const FOLDER = mkdtempSync(join(tmpdir(), "palette-e2e-"));
const FOLDER_NAME = FOLDER.split("/").pop();

async function seed(page) {
  await provisionAndLogin(page.request, U, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: process.env.MOCK_URL ?? "http://127.0.0.1:9",
          contextWindow: 200000,
        },
      ],
    },
  });
  const agent = await page.request.post(`${BASE}/api/projects/${projectId}/agents`, {
    data: { agentId: "lighthouse", name: "Lighthouse", description: "Watches the release train" },
  });
  expect(agent.ok() || agent.status() === 409, "create agent").toBeTruthy();
  mkdirSync(join(FOLDER, "src"), { recursive: true });
  writeFileSync(join(FOLDER, "src", "harbour-map.ts"), "export {};\n");
  for (const [title, workspace] of [
    ["Chart the northern harbour", FOLDER],
    ["Plan the spring regatta", undefined],
  ]) {
    const res = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      {
        data: {
          provider: "custom",
          modelId: "claude-4-8",
          approvalMode: "allow-all",
          ...(workspace ? { workspace } : {}),
        },
      },
    );
    expect(res.ok(), "create session").toBeTruthy();
    const body = await res.json();
    const id = body.session?.sessionId ?? body.sessionId;
    await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
  }
}

const panel = (page) => page.getByRole("dialog");
const field = (page) => panel(page).getByRole("combobox");
const pressedTab = (page) => panel(page).locator("[data-palette-tab][aria-pressed=true]");
// Each test seeds the same titles again, so a row may be there more than once: take the first.
const row = (page, text) =>
  panel(page)
    .getByRole("option", { name: new RegExp(text) })
    .first();

async function openPalette(page, chord = "ControlOrMeta+K") {
  await page.keyboard.press(chord);
  await expect(field(page)).toBeFocused();
}

async function retype(page, text) {
  await field(page).fill("");
  await field(page).pressSequentially(text);
}

test.describe("search palette", () => {
  test.beforeEach(async ({ page }) => {
    await seed(page);
    await page.goto(`${BASE}/chat`);
    await expect(page.getByText("Plan the spring regatta").first()).toBeVisible();
  });

  test("opens on All with a combobox over the results, and on Commands with ⌘⇧P", async ({
    page,
  }) => {
    await openPalette(page);
    await expect(pressedTab(page)).toHaveText("全部");
    await expect(row(page, "Plan the spring regatta")).toBeVisible();
    const active = await field(page).getAttribute("aria-activedescendant");
    expect(active).toBeTruthy();
    await expect(panel(page).locator(`[id="${active}"]`)).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await openPalette(page, "ControlOrMeta+Shift+P");
    await expect(pressedTab(page)).toHaveText("命令");
    await expect(row(page, "新建对话")).toBeVisible();
  });

  test("⌘K, Enter goes to the last conversation that is not open already, and back", async ({
    page,
  }) => {
    const go = async () => {
      const from = page.url();
      await openPalette(page);
      await expect(panel(page).locator("[role=option][aria-selected=true]")).toBeVisible();
      await page.keyboard.press("Enter");
      await expect(panel(page)).toHaveCount(0);
      await expect(page).not.toHaveURL(from);
      await expect(page).toHaveURL(/\/chat\/session-/);
      return page.url();
    };
    const last = await go();
    expect(await go()).not.toBe(last);
    expect(await go()).toBe(last);
  });

  test("walks every filter tab with Tab, each finding its own rows", async ({ page }) => {
    await openPalette(page);
    const tabs = [
      ["对话", "northern", "Chart the northern harbour"],
      ["Agent", "release train", "Lighthouse"],
      ["工作区与文件", "harbour", "harbour-map.ts"],
      ["应用", "模型", "模型"],
      ["命令", "新建", "新建对话"],
      ["设置", "主题", "主题"],
    ];
    for (const [tab, query, expected] of tabs) {
      await field(page).fill("");
      await page.keyboard.press("Tab");
      await expect(pressedTab(page)).toHaveText(tab);
      await expect(field(page)).toBeFocused();
      await retype(page, query);
      await expect(row(page, expected)).toBeVisible();
    }
    // The folder itself is a workspace row too.
    await field(page).fill("");
    for (let i = 0; i < 3; i++) await page.keyboard.press("Shift+Tab");
    await expect(pressedTab(page)).toHaveText("工作区与文件");
    await retype(page, FOLDER_NAME);
    await expect(row(page, FOLDER_NAME)).toBeVisible();
  });

  test("narrows with a prefix, and runs an Agent's two actions", async ({ page }) => {
    await openPalette(page);
    await field(page).pressSequentially(">sett");
    await expect(pressedTab(page)).toHaveText("命令");
    await expect(field(page)).toHaveValue("sett");
    await page.keyboard.press("Escape");

    await openPalette(page);
    await field(page).pressSequentially("#regatta");
    await expect(pressedTab(page)).toHaveText("对话");
    await expect(row(page, "Plan the spring regatta")).toBeVisible();
    await page.keyboard.press("Escape");

    await openPalette(page);
    await field(page).pressSequentially("@lighth");
    await expect(pressedTab(page)).toHaveText("Agent");
    await expect(row(page, "Lighthouse")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/agents\/lighthouse/);

    await openPalette(page);
    await field(page).pressSequentially("@lighth");
    await expect(row(page, "Lighthouse")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/chat\//);
    // The new chat is ready to be written in, though the palette had the caret as it came up.
    await expect(page.getByRole("textbox").last()).toBeFocused();

    // From the draft itself, and from the sidebar's row: the caret goes to the composer too.
    const searchRow = page
      .locator("[data-sidebar=sidebar] nav")
      .first()
      .getByRole("button", { name: /^搜索/ });
    await searchRow.click();
    await expect(field(page)).toBeFocused();
    await field(page).pressSequentially(">新建对话");
    await expect(row(page, "新建对话")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(0);
    await expect(page.getByRole("textbox").last()).toBeFocused();
  });

  test("a late answer joins below the lit row, which Enter opens", async ({ page }) => {
    // The file's name starts with the word, so it would come first; its answer is held back.
    // It is a plain request, which the next keystroke can end.
    let land;
    const held = new Promise((done) => (land = done));
    let searches = 0;
    await page.route(/\/search\?workspace=/, async (route) => {
      searches += 1;
      const response = await route.fetch();
      await held;
      await route.fulfill({ response });
    });
    await page.reload();
    await expect(page.getByText("Plan the spring regatta").first()).toBeVisible();
    await openPalette(page);
    await field(page).pressSequentially("harbour");
    const lit = row(page, "Chart the northern harbour");
    await expect(lit).toHaveAttribute("aria-selected", "true");
    const { y } = await lit.boundingBox();
    await expect.poll(() => searches).toBeGreaterThan(0);
    await expect(row(page, "harbour-map.ts")).toHaveCount(0);
    land();
    await expect(row(page, "harbour-map.ts")).toBeVisible();
    await expect(lit).toHaveAttribute("aria-selected", "true");
    expect((await lit.boundingBox()).y).toBe(y);
    await page.keyboard.press("Enter");
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/chat\//);
  });

  test("keeps the list while a word is composed, and searches it once confirmed", async ({
    page,
  }) => {
    const input = await page.context().newCDPSession(page);
    await openPalette(page);
    const recent = row(page, "Plan the spring regatta");
    await expect(recent).toBeVisible();
    for (const text of ["g", "gang", "gang\u2006kou", "港kou"]) {
      const end = text.length;
      await input.send("Input.imeSetComposition", { text, selectionStart: end, selectionEnd: end });
      await expect(field(page)).toHaveValue(text);
      // Longer than a server answer waits for typing to pause.
      await page.waitForTimeout(300);
      await expect(recent).toBeVisible();
    }
    await input.send("Input.insertText", { text: "northern" });
    await expect(row(page, "Chart the northern harbour")).toHaveAttribute("aria-selected", "true");
    await expect(recent).toHaveCount(0);
  });

  test("closes on Escape and gives focus back", async ({ page }) => {
    const composer = page.getByRole("textbox").last();
    await composer.click();
    await openPalette(page);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(composer).toBeFocused();
  });

  test("searches every Project by default, and the place picker never switches the Project", async ({
    page,
  }) => {
    // A second Project with a conversation of its own.
    const made = await page.request.post(`${BASE}/api/projects`, {
      // A member's Project id starts with their name.
      data: { projectId: `${U}-keep`, name: "Lighthouse keep" },
    });
    expect(made.ok() || made.status() === 409, "create project").toBeTruthy();
    await page.request.put(`${BASE}/api/projects/${U}-keep/models`, {
      data: {
        defaultModel: { provider: "custom", modelId: "claude-4-8" },
        models: [
          {
            provider: "custom",
            modelId: "claude-4-8",
            apiKey: "sk-mock",
            baseUrl: process.env.MOCK_URL ?? "http://127.0.0.1:9",
            contextWindow: 200000,
          },
        ],
      },
    });
    const res = await page.request.post(
      `${BASE}/api/projects/${U}-keep/agents/default_agent/sessions`,
      { data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" } },
    );
    expect(res.ok(), "create session").toBeTruthy();
    {
      const body = await res.json();
      const id = body.session?.sessionId ?? body.sessionId;
      await page.request.patch(`${BASE}/api/sessions/${id}`, {
        data: { title: "Polish the far lamp" },
      });
    }
    await page.reload();
    await expect(page.getByText("Plan the spring regatta").first()).toBeVisible();
    const current = await page.evaluate(() => localStorage.getItem("penguin.lastProjectId"));

    await openPalette(page);
    // The app behind is dimmed, never blurred.
    const scrim = page.locator("[data-command-dialog=search]");
    await expect(scrim).toHaveCSS("backdrop-filter", "none");
    await expect(scrim).toHaveCSS("background-color", /0\.3\)$/);
    const picker = panel(page).getByRole("button", { name: /搜索范围/ });
    await expect(picker).toContainText("所有位置");
    await field(page).pressSequentially("far lamp");
    await expect(row(page, "Polish the far lamp")).toBeVisible();

    // Narrowing to the current Project drops the other's row, in every frame from the pick on,
    // and keeps the app where it was.
    await picker.click();
    await page.evaluate(() => {
      window.__sawFarLamp = false;
      const watch = () => {
        const rows = [...document.querySelectorAll("[role=dialog] [role=option]")];
        if (window.__watching && rows.some((r) => r.textContent.includes("Polish the far lamp")))
          window.__sawFarLamp = true;
        if (document.querySelector("[role=dialog]")) requestAnimationFrame(watch);
      };
      window.__watching = false;
      requestAnimationFrame(watch);
      // Watching starts once the pick has been made (the menu closes).
      const menuGone = () =>
        document.querySelector("[role=menu]")
          ? requestAnimationFrame(menuGone)
          : (window.__watching = true);
      requestAnimationFrame(menuGone);
    });
    await page
      .getByRole("menuitemradio")
      .filter({ hasNotText: /所有|这台电脑|Lighthouse keep/ })
      .first()
      .click();
    await expect(row(page, "Polish the far lamp")).toHaveCount(0);
    expect(await page.evaluate(() => localStorage.getItem("penguin.lastProjectId"))).toBe(current);
    expect(await page.evaluate(() => window.__sawFarLamp)).toBe(false);

    // Back on all places, the other Project's row comes back, and opens in its Project.
    await picker.click();
    await page.getByRole("menuitemradio", { name: "所有项目" }).click();
    await expect(field(page)).toBeFocused();
    await expect(row(page, "Polish the far lamp")).toBeVisible();
    for (
      let i = 0;
      i < 10 && (await row(page, "Polish the far lamp").getAttribute("aria-selected")) !== "true";
      i++
    )
      await page.keyboard.press("ArrowDown");
    await expect(row(page, "Polish the far lamp")).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/chat\//);
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem("penguin.lastProjectId")))
      .toBe(`${U}-keep`);
  });

  test("a folder's ⌘Enter shows its conversations, and Escape still returns focus", async ({
    page,
  }) => {
    const composer = page.getByRole("textbox").last();
    await composer.click();
    await openPalette(page);
    await field(page).pressSequentially(FOLDER_NAME);
    // The folder's own row: a conversation's row names the folder too, in its detail.
    const folder = panel(page).locator('[role=option][data-value^="folder:"]').first();
    await expect(folder).toBeVisible();
    // The server's conversation search lands after a pause: let every row arrive, then move to
    // the folder by keyboard, so no row slides in under the highlight.
    await expect(panel(page).getByText("正在搜索…")).toHaveCount(0);
    await page.waitForTimeout(500);
    for (let i = 0; i < 10 && (await folder.getAttribute("aria-selected")) !== "true"; i++)
      await page.keyboard.press("ArrowDown");
    await expect(folder).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("ControlOrMeta+Enter");
    await expect(pressedTab(page)).toHaveText("对话");
    await expect(field(page)).toHaveValue(FOLDER_NAME);
    await expect(row(page, "Chart the northern harbour")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    await expect(composer).toBeFocused();
  });

  test("the sidebar's Search row opens the palette on All, and shows ⌘K", async ({ page }) => {
    // Opened last on Commands (⌘⇧P): the row still opens on All, never on the last tab.
    await openPalette(page, "ControlOrMeta+Shift+P");
    await expect(pressedTab(page)).toHaveText("命令");
    await page.keyboard.press("Escape");
    await expect(panel(page)).toHaveCount(0);
    const searchRow = page
      .locator("[data-sidebar=sidebar] nav")
      .first()
      .getByRole("button", { name: /^搜索/ });
    await searchRow.hover();
    await expect(page.locator("[data-slot=tooltip-content], [role=tooltip]").first()).toContainText(
      /K/,
    );
    await searchRow.click();
    await expect(field(page)).toBeFocused();
    await expect(pressedTab(page)).toHaveText("全部");
    await expect(field(page)).toHaveValue("");
  });

  test("one left edge runs down the panel, and no tab is cut for a hint", async ({ page }) => {
    for (const lang of ["zh", "en"]) {
      await page.request.put(`${BASE}/api/me/prefs`, { data: { lang } });
      await page.reload();
      await expect(page.getByText("Plan the spring regatta").first()).toBeVisible();
      await openPalette(page);
      await expect(row(page, "Plan the spring regatta")).toBeVisible();
      const edges = await page.evaluate(() => {
        const dialog = document.querySelector("[role=dialog]");
        const words = (el) => {
          const range = document.createRange();
          range.selectNodeContents(el);
          return range.getBoundingClientRect().left;
        };
        const option = dialog.querySelector("[role=option]");
        return {
          headings: [
            words(dialog.querySelector("[data-palette-meta] > span")),
            words(dialog.querySelector("[data-palette-heading] > span")),
            words(dialog.querySelector("[data-palette-tab]")),
          ],
          names: [
            dialog.querySelector("input").getBoundingClientRect().left,
            words(option.children[1]),
          ],
        };
      });
      for (const group of Object.values(edges))
        expect(Math.max(...group) - Math.min(...group), JSON.stringify(edges)).toBeLessThan(1);
      // On every tab that has rows, with the row lit that names the longest second action.
      const cut = () =>
        page.evaluate(() => {
          const strip = document.querySelector("[data-palette-foot] [role=group]").parentElement;
          return strip.scrollWidth - strip.clientWidth;
        });
      for (let i = 0; i < 7; i++) {
        expect(await cut(), `${lang}, tab ${i}`).toBeLessThanOrEqual(0);
        await page.keyboard.press("Tab");
        await page.waitForTimeout(150);
      }
      await page.keyboard.press("Escape");
      await expect(panel(page)).toHaveCount(0);
    }
  });

  test("on a phone the placeholder fits, and the tab strip says that it goes on", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    for (const lang of ["zh", "en"]) {
      await page.request.put(`${BASE}/api/me/prefs`, { data: { lang } });
      await page.reload();
      await page.waitForLoadState("networkidle");
      await openPalette(page);
      for (let i = 0; i < 7; i++) {
        const { text, room } = await field(page).evaluate((input) => {
          const style = getComputedStyle(input);
          const pen = document.createElement("canvas").getContext("2d");
          pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          return { text: pen.measureText(input.placeholder).width, room: input.clientWidth };
        });
        expect(text, `${lang}, tab ${i}`).toBeLessThanOrEqual(room);
        const strip = panel(page).locator("[data-palette-foot] [role=group]").locator("..");
        // The strip is measured once it is on screen, a moment after the panel.
        await expect
          .poll(
            () =>
              strip.evaluate((e) => {
                const goesOn = [e.scrollLeft > 1, e.scrollLeft < e.scrollWidth - e.clientWidth - 1];
                return ["s", "e"].every(
                  (side, at) =>
                    parseFloat(e.style.getPropertyValue(`--_sf-${side}`) || "0") > 0 === goesOn[at],
                );
              }),
            `${lang}, tab ${i}: each end that goes on is faded, and no other`,
          )
          .toBe(true);
        const was = await pressedTab(page).textContent();
        await page.keyboard.press("Tab");
        await expect(pressedTab(page)).not.toHaveText(was);
        // The tab switched to comes into sight, whole, and the strip to rest.
        const place = () =>
          pressedTab(page).evaluate((button) => {
            const box = button.parentElement.parentElement.getBoundingClientRect();
            const own = button.getBoundingClientRect();
            const inSight = own.left >= box.left - 1 && own.right <= box.right + 1;
            return `${inSight ? "in" : "out of"} sight at ${Math.round(own.left)}`;
          });
        let last = "";
        await expect(async () => {
          const before = last;
          last = await place();
          expect(last, `${lang}, after ${i + 1} switches`).toMatch(/^in sight/);
          expect(last).toBe(before);
        }).toPass({ intervals: [250] });
      }
      await page.keyboard.press("Escape");
      await expect(panel(page)).toHaveCount(0);
    }
  });
});
