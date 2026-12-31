/**
 * The home page's "one sentence makes an app" example, walked as a new user walks it.
 *
 * - Given a new conversation, when the person presses "Build New App" and types their idea, the
 *   idea takes the place of the prompt's blank, and the Agent that gets it puts an app on the
 *   App Center.
 * - Given that app is open with something typed into it, when the person asks for a change in the
 *   conversation, the open app shows the change without the page reloading, and what they typed
 *   is still there.
 * - Given the app was just built, "Publish App" offers it.
 */
import { expect, test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";

const APP = "default_agent/expense-log";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000 });

test("one sentence makes an app that changes while it is open and can be published", async ({
  page,
}) => {
  test.setTimeout(180_000);
  // Linking a package into the server is an administrator's right, so the owner of this
  // installation walks it, in a Project of its own.
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const project = await openProject(page, "journey_app");
  try {
    const composer = page.getByRole("textbox", { name: /^Type a message/ });
    await page.goto("/chat/new");
    await page.getByRole("button", { name: "Build New App", exact: true }).click();
    await expect(composer).toBeFocused();
    await page.keyboard.type("A journey expense log that sorts what I type");
    await expect(composer).toHaveValue(
      /when done:\nA journey expense log that sorts what I type\n/,
    );
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Expense log is on the App Center.")).toBeVisible({
      timeout: 90_000,
    });

    const appPage = await page.context().newPage();
    await appPage.goto("/apps");
    await appPage.locator(`li[data-app="${APP}"] > button`).click();
    const app = appPage.frameLocator("iframe[src*='/workbenches/expense-log/ui/']:visible");
    await app.getByRole("textbox", { name: "Expense" }).fill("Lunch 12");
    await app.getByRole("button", { name: "Add" }).click();
    await expect(app.getByRole("listitem")).toHaveText(["Lunch 12"]);
    await appPage.evaluate(() => (window.stillTheSamePage = true));

    await composer.fill("Add a journey monthly budget to the app");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(app.getByText("Monthly budget: 500")).toBeVisible({ timeout: 90_000 });
    await expect(app.getByRole("listitem")).toHaveText(["Lunch 12"]);
    expect(await appPage.evaluate(() => window.stillTheSamePage)).toBe(true);

    await appPage.goto("/chat/new");
    await appPage.getByRole("button", { name: "Publish App", exact: true }).click();
    await appPage.getByText("General Agent / expense-log").click();
    await expect(appPage.getByRole("textbox", { name: /^Type a message/ })).toHaveValue(
      /Package the app "Expense log"/,
    );
  } finally {
    // The package was linked into the server, which the rest of the suite shares.
    await page.request.delete(
      `/api/projects/${project.projectId}/plugins/installed?specifier=expense-log`,
    );
    await project.remove();
  }
});
