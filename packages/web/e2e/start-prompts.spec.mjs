/**
 * A saved account shortcut is directly usable on a fresh draft alongside the built-in app
 * shortcuts ("Build new app", "Optimize app" and "Publish app"). The shortcut can be renamed,
 * reloaded and deleted.
 */
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

/**
 * Nothing on the row or around it is wider than its box. The row reaches past its column by the
 * room its buttons' focus rings need (a quarter of the text size, and one pixel for rounding),
 * which cuts nothing.
 */
async function fit(group) {
  await expect
    .poll(() =>
      group.evaluate((row) => {
        const over = [];
        const ring = parseFloat(getComputedStyle(document.documentElement).fontSize) / 4 + 1;
        for (let el = row; el; el = el.parentElement)
          if (el.scrollWidth > el.clientWidth + (el === row ? 0 : ring))
            over.push([el.tagName, el.clientWidth, el.scrollWidth]);
        return over;
      }),
    )
    .toEqual([]);
}

test("saved prompts sit alongside the preset shortcuts and can be managed from a phone", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await provisionAndLogin(page.request, "startprompts", "password123");
  await setAccountPrefs(page.request, {
    lang: "en",
    themeId: "doodle",
    draftShortcuts: [
      { id: "sc-reading", title: "Reading notes", prompt: "Summarize my reading notes." },
    ],
  });
  await page.goto(process.env.BASE_URL + "/chat/new");
  const setup = page.getByRole("dialog");
  await setup.getByRole("button", { name: "Later" }).click();
  const shortcuts = page.getByRole("group", { name: "Examples and shortcuts" });
  await expect(page.getByRole("heading", { name: "PenguinHarness", exact: true })).toBeVisible();
  await fit(shortcuts);
  const suggestions = shortcuts.locator('[data-slot="suggestion"]');
  await expect(suggestions).toHaveCount(3);
  expect(await suggestions.allTextContents()).toEqual([
    "Build new app",
    "Optimize app",
    "Publish app",
  ]);
  const draft = page.locator('[data-slot="composer"] textarea').first();
  await shortcuts.getByRole("button", { name: "Reading notes", exact: true }).click();
  await expect(draft).toHaveValue("Summarize my reading notes.");
  await shortcuts.getByRole("button", { name: "Manage shortcuts", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Edit" }).click();
  await page
    .getByRole("dialog")
    .getByRole("textbox", { name: /^Name\b/ })
    .fill("Book notes");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(
    shortcuts.locator('[data-slot="saved-prompt"][aria-label="Book notes"]'),
  ).toHaveCount(1);
  await page.reload();
  await expect(
    shortcuts.locator('[data-slot="saved-prompt"][aria-label="Book notes"]'),
  ).toHaveCount(1);
  await shortcuts.getByRole("button", { name: "Manage shortcuts", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(shortcuts.getByRole("button", { name: "Book notes" })).toHaveCount(0);
  await expect(shortcuts.getByRole("button", { name: "New shortcut", exact: true })).toBeVisible();
});

test("long shortcut names fit the keyboard-accessible row on a desktop", async ({ page }) => {
  await page.setViewportSize({ width: 1100, height: 700 });
  await provisionAndLogin(page.request, "longshortcuts", "password123");
  const longName = "笔记".repeat(10) + " report";
  await setAccountPrefs(page.request, {
    lang: "en",
    draftShortcuts: [
      { id: "sc-chinese", title: longName, prompt: "A longer Chinese shortcut" },
      {
        id: "sc-english",
        title: "Quarterly report and follow-up",
        prompt: "A longer English shortcut",
      },
    ],
  });
  await page.goto("/chat/new");
  await page.getByRole("dialog").getByRole("button", { name: "Later" }).click();
  const strip = page.getByRole("group", { name: "Examples and shortcuts" });
  await fit(strip);
  const saved = strip.getByRole("button", { name: longName, exact: true });
  await saved.click();
  await expect(page.locator('[data-slot="composer"] textarea')).toHaveValue(
    "A longer Chinese shortcut",
  );
  const brand = await page.locator('[data-slot="brand"]').boundingBox(),
    box = await page.locator('[data-slot="composer"]').boundingBox(),
    starts = await page.locator('[data-slot="examples"]').boundingBox();
  // The home is the conversation before its first message: the mark, the line and the quick
  // starts above, the composer pinned at the foot under them.
  expect(brand.y + brand.height).toBeLessThanOrEqual(starts.y);
  expect(starts.y + starts.height).toBeLessThanOrEqual(box.y);
});

/** The start page's buttons and brand that are cut, and how many buttons are whole. */
const inRoom = (page) =>
  page.evaluate(() => {
    /** How much of `el` shows, 0 to 1, of what everything that cuts it up to the page's scroller leaves. */
    const seen = (el) => {
      const box = el.getBoundingClientRect();
      if (!box.height || getComputedStyle(el).visibility === "hidden") return 0;
      let { left, top, right, bottom } = box;
      const scroller = el.closest("[data-prompt-input-page]");
      for (let up = el; up !== scroller;) {
        up = up.parentElement;
        if (getComputedStyle(up).overflowY === "visible") continue;
        const cut = up.getBoundingClientRect();
        [left, right] = [Math.max(left, cut.left), Math.min(right, cut.right)];
        [top, bottom] = [Math.max(top, cut.top), Math.min(bottom, cut.bottom)];
      }
      // A focus ring's room round the column shows a hair of what stands beside it.
      if (right - left < 8 || bottom - top < 1) return 0;
      return (bottom - top) / box.height;
    };
    const parts = [
      ...document.querySelectorAll('[data-slot="examples"] button'),
      document.querySelector('[data-slot="brand"]'),
    ].map((el) => ({ name: el.textContent, brand: el.dataset.slot === "brand", seen: seen(el) }));
    return {
      half: parts.filter((part) => part.seen > 0 && part.seen < 0.97).map((part) => part.name),
      whole: parts.filter((part) => !part.brand && part.seen >= 0.97).length,
    };
  });

test("while a text grows in a low window, what is left of the page is whole", async ({ page }) => {
  await provisionAndLogin(page.request, "lowstart", "password123");
  await setAccountPrefs(page.request, {
    lang: "en",
    draftShortcuts: ["Weekly report", "Reading notes"].map((title, i) => ({
      id: `low-${i}`,
      title,
      prompt: "Write it.",
    })),
  });
  await page.goto("/chat/new");
  await page.getByRole("dialog").getByRole("button", { name: "Later" }).click();
  const text = page.locator('[data-slot="composer"] textarea').first();
  const buttons = page.locator('[data-slot="examples"]').getByRole("button");
  await expect(buttons).toHaveCount(6);
  for (const [width, height] of [
    [1024, 560],
    [768, 620],
    [390, 780],
  ]) {
    await page.setViewportSize({ width, height });
    await text.fill("");
    for (let lines = 1; lines < 16; lines += 1) {
      await expect
        .poll(() => inRoom(page).then(({ half }) => half), `${lines} lines at ${width} px`)
        .toEqual([]);
      await text.press("Shift+Enter");
    }
    // The text leaves room for two rows, of two buttons at the least.
    expect((await inRoom(page)).whole, `buttons at ${width} px`).toBeGreaterThanOrEqual(4);
  }
});

for (const lang of ["zh", "en"]) {
  test(`examples stay inside each ancestor at page and pane widths in ${lang}`, async ({
    page,
  }) => {
    await provisionAndLogin(page.request, "examplefit" + lang, "password123");
    const family = "👩‍👩‍👦";
    const title = "Cafe\u0301 " + family + " notes for two teams";
    const second = title + " B";
    const prompt = "Write the full plan.\nInclude a checklist for both teams.";
    await setAccountPrefs(page.request, {
      lang,
      draftShortcuts: [
        { id: "fit-a", title, prompt: "First plan" },
        { id: "fit-b", title: second, prompt },
      ],
    });
    await page.goto("/chat/new");
    await page
      .getByRole("dialog")
      .getByRole("button", { name: /Later|稍后/ })
      .click();
    const row = page.locator('[data-slot="examples"]');
    await expect(row.locator('[data-slot="saved-prompt"]')).toHaveCount(2);
    const { chat } =
      lang === "en"
        ? (await import("../src/lib/strings-en.ts")).en
        : (await import("../src/lib/strings.ts")).zh;
    const firstSuggestion = row.locator('[data-slot="suggestion"]').first();
    await expect(firstSuggestion).toHaveAccessibleName(chat.exampleTasks.buildApp.label);
    await firstSuggestion.click();
    await expect(page.locator('[data-slot="composer"] textarea').first()).toHaveValue(
      chat.exampleTasks.buildApp.prompt,
    );
    for (const width of [320, 375, 768, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      await fit(row);
      await row.evaluate((el) => {
        el.parentElement.style.maxWidth = "240px";
        document.documentElement.style.fontSize = "22px";
      });
      await fit(row);
      const item = row.getByRole("button", { name: second, exact: true });
      await expect(item).toHaveAccessibleName(second);
      await item.click();
      // A fill over what an earlier fill put there, untouched, goes straight in.
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(page.locator('[data-slot="composer"] textarea').first()).toHaveValue(prompt);
      // The longest example again: the box gives way to the notices over it, so Send stays.
      await firstSuggestion.click();
      await expect(page.locator('[data-slot="composer"] textarea').first()).toHaveValue(
        chat.exampleTasks.buildApp.prompt,
      );
      await expect(
        page.locator('[data-slot="composer"] button[type="submit"]').first(),
        `Send at ${width} px`,
      ).toBeInViewport({ ratio: 1 });
      await expect(
        page.locator('[data-slot="prompt-input-details"]').first(),
        `the row under the box at ${width} px`,
      ).toBeInViewport({ ratio: 1 });
      await row.evaluate((el) => {
        el.parentElement.style.maxWidth = "";
        document.documentElement.style.fontSize = "";
      });
    }
  });
}
