/**
 * Hands-off web operations: walks/browser-operations.mjs in both languages, on the practice shop
 * served by journey-shop.mjs.
 *
 * The browser is the test's own Chromium with the extension of packages/browser-extension loaded:
 * it is where the person uses PenguinHarness, signs in, and sees the Agent's tab. The model is
 * scripted; the Agent's commands are the real `penguin browser`. Beyond what the walk sees, an Agent
 * asked before a browser is connected says to connect one, and one that is done leaves no tab open.
 */
import { fileURLToPath } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";
import { startShop } from "./journey-shop.mjs";
import * as browserOperations from "./walks/browser-operations.mjs";
import { startConversation } from "./walks/conversation.mjs";
import { runWalk } from "./walks/run-walk.mjs";

const EXTENSION = fileURLToPath(new URL("../../browser-extension/dist", import.meta.url));

const test = base.extend({
  // Only Chromium itself, not its headless shell, loads an extension.
  context: async ({ baseURL }, use, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath("chrome"), {
      channel: "chromium",
      baseURL,
      viewport: null,
      // The extension reads in Chrome's language. An emulated one ends for all its pages when the
      // page that holds it closes, so its little window and the page behind it could disagree.
      locale: undefined,
      args: [
        `--disable-extensions-except=${EXTENSION}`,
        `--load-extension=${EXTENSION}`,
        "--silent-debugger-extension-api",
        "--window-size=1440,900",
      ],
    });
    context.setDefaultTimeout(20_000);
    await use(context);
    await context.close();
  },
});

for (const lang of ["en", "zh"]) {
  test(`an Agent files a report on a signed-in site, then every day by itself (${lang})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(420_000);
    // Each person's Chrome is paired with their account, so a rerun is somebody else.
    const account = `journeyshop${lang}${test.info().repeatEachIndex}`;
    await provisionAndLogin(page.request, account, "password123");
    await setAccountPrefs(page.request, { lang });
    const project = await openProject(page, `${account}-web`);
    const shop = await startShop();
    const ctx = {
      page,
      context,
      lang,
      project: project.projectId,
      waitMs: 60_000,
      account,
      shop,
    };
    try {
      await page.goto("/chat/new");
      await startConversation(ctx, browserOperations.CHORE[lang](shop.url));
      await expect(page.getByText("I have no browser yet.")).toBeVisible({ timeout: 60_000 });

      await runWalk(browserOperations, ctx);
      const shopTabs = context.pages().filter((tab) => tab.url().startsWith(shop.url));
      expect(shopTabs).toEqual([ctx.shopTab]);
    } finally {
      await project.remove();
      await shop.close();
    }
  });
}
