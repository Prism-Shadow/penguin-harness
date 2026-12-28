/**
 * Hands-off web operations: a chore on a site, done by an Agent in the person's own Chrome.
 *
 * - Given no browser is connected, when the person asks for the chore, the Agent says to connect
 *   their Chrome; with the address and the code the Browser panel shows, the extension pairs.
 * - Given they signed in on the site once, when they ask again, the Agent reads the numbers on one
 *   page and files them on another in their Chrome, and the site and the answer show the report.
 * - Given a daily task with that request, when its time comes, the day's new numbers are filed and
 *   reported in the conversation though nobody is there.
 *
 * The browser is the test's own Chromium with the extension of packages/browser-extension loaded:
 * it is where the person uses PenguinHarness, signs in, and sees the Agent's tab. The site is
 * journey-shop.mjs. The Agent's commands are the real `penguin browser`.
 */
import { fileURLToPath } from "node:url";
import { test as base, chromium, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";
import { SHOPKEEPER, startShop } from "./journey-shop.mjs";
import { FIRST_RUN_MS, createDailyTask, openTool } from "./journey-tools.mjs";

const EXTENSION = fileURLToPath(new URL("../../browser-extension/dist", import.meta.url));

const test = base.extend({
  // Only Chromium itself, not its headless shell, loads an extension.
  context: async ({ baseURL }, use, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath("chrome"), {
      channel: "chromium",
      baseURL,
      locale: "en-US",
      viewport: null,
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

test("an Agent files a report on a signed-in site, then every day by itself", async ({
  page,
  context,
}) => {
  test.setTimeout(180_000);
  // Each person's Chrome is paired with their account, so a rerun is somebody else.
  const person = `journeyshop${test.info().repeatEachIndex}`;
  await provisionAndLogin(page.request, person, "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const project = await openProject(page, `${person}-web`);
  const shop = await startShop();
  const chore = `On the journey shop at ${shop.origin}, add up today's orders and file the report`;
  const ask = async () => {
    await page.getByRole("textbox", { name: /^Type a message/ }).fill(chore);
    await page.getByRole("button", { name: "Send", exact: true }).click();
  };
  try {
    await page.goto("/chat/new");
    await ask();
    await expect(page.getByText("I have no browser yet.")).toBeVisible({ timeout: 60_000 });

    await openTool(page, "Browser");
    const panel = page.getByTestId("browser-chrome-surface");
    await expect(panel.getByTestId("browser-pairing-code")).toHaveText(/^[A-Za-z0-9_-]{43}$/);
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
    const pairing = await context.newPage();
    await pairing.goto(new URL("/pages/pair.html", worker.url()).href);
    await pairing
      .getByRole("textbox", { name: "Server address" })
      .fill(await panel.getByTestId("browser-pairing-server").innerText());
    await pairing
      .getByRole("textbox", { name: "Pairing code" })
      .fill(await panel.getByTestId("browser-pairing-code").innerText());
    await pairing.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(pairing.getByRole("listitem").filter({ hasText: "Connected" })).toBeVisible();
    await pairing.close();
    await expect(panel).toHaveAttribute("data-standing", "connected");

    const site = await context.newPage();
    await site.goto(shop.origin + "/orders");
    await site.getByRole("textbox", { name: "User" }).fill(SHOPKEEPER.user);
    await site.getByLabel("Password").fill(SHOPKEEPER.password);
    await site.getByRole("button", { name: "Sign in" }).click();
    await expect(site.getByRole("heading", { name: "Orders today" })).toBeVisible();

    await page.bringToFront();
    const agentTab = context.waitForEvent("page");
    await ask();
    const worked = await agentTab;
    const filed = page.getByText("Filed the daily report. It reads 3 orders, 100.");
    await expect(filed).toBeVisible({ timeout: 60_000 });
    expect(worked.isClosed()).toBe(true);
    await site.goto(shop.origin + "/report");
    await expect(site.getByRole("listitem")).toHaveText(["3 orders, 100"]);

    await page.bringToFront();
    shop.orders.push(60);
    await createDailyTask(page, { name: "shop_report", prompt: chore });
    await expect(page.getByText("Filed the daily report. It reads 4 orders, 160.")).toBeVisible({
      timeout: FIRST_RUN_MS,
    });
    await site.reload();
    await expect(site.getByRole("listitem")).toHaveText(["3 orders, 100", "4 orders, 160"]);
  } finally {
    await project.remove();
    await shop.close();
  }
});
