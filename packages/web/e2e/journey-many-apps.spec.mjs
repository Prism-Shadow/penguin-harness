/**
 * The home page's "one Harness OS runs many Agent apps" example: two apps and a conversation at
 * once, from one window.
 *
 * - Given a question asked in one app and a conversation under way, when the person opens another
 *   app, the first keeps its place in the sidebar and both keep working.
 * - Given both are working, the Task Manager lists each as running, the app's work under the
 *   app's name.
 * - Given the app has answered while it was off screen, going back to it shows the answer.
 */
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";

const QUESTION = "journey held reply: where do I see what my apps cost?";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000 });

test("two apps and a conversation work side by side and the Task Manager lists them", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await provisionAndLogin(page.request, "journeyapps", "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const project = await openProject(page, "journeyapps-many");
  // An installation's first Project ships Support; this one gets it the same way, as a plugin.
  const agents = `/api/projects/${project.projectId}/agents`;
  for (const [route, data] of [
    [agents, { agentId: "penguin_support", name: "PenguinHarness Support" }],
    [`${agents}/penguin_support/plugins`, { names: ["penguin-support"] }],
  ]) {
    const made = await page.request.post(route, { data });
    expect(made.ok(), await made.text()).toBeTruthy();
  }
  const openApp = async (key) => {
    await page.getByRole("link", { name: /^App Center/ }).click();
    await page.locator(`li[data-app="${key}"] > button`).click();
  };
  const appRow = (key) =>
    page.getByRole("navigation", { name: "Apps", exact: true }).locator(`[data-app-row="${key}"]`);
  try {
    await page.goto("/chat/new");
    await page
      .locator('[data-slot="composer"] textarea')
      .first()
      .fill("journey held reply: plan my week");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Looking into it.")).toBeVisible();

    await openApp("penguin_support/support");
    const support = page.frameLocator("iframe[src*='/workbenches/support/ui/']:visible");
    await support.getByRole("button", { name: "New question" }).click();
    await support.getByRole("textbox", { name: "Question", exact: true }).fill(QUESTION);
    await support.getByRole("button", { name: "Submit question" }).click();
    await expect(support.getByText("Looking into it.")).toBeVisible();

    await openApp("default_agent/benchmark");
    await expect(
      page
        .frameLocator("iframe[src*='/workbenches/benchmark/ui/']:visible")
        .getByRole("heading", { name: "Self-Evolution Workbench" }),
    ).toBeVisible();
    await expect(appRow("penguin_support/support")).toBeVisible();
    await expect(appRow("default_agent/benchmark")).toBeVisible();

    await openApp("system_agent/tasks");
    const tasks = page.getByRole("main");
    await expect(tasks.getByText("PenguinHarness Support", { exact: false }).first()).toBeVisible();
    await expect(tasks.getByText("(2 running, 0 idle)")).toBeVisible();

    expect((await fetch(`${process.env.MOCK_URL}/journey/release`)).status).toBe(204);
    await appRow("penguin_support/support").click();
    await expect(support.getByText("Here is the finished answer.")).toBeVisible();
  } finally {
    await fetch(`${process.env.MOCK_URL}/journey/release`);
    await project.remove();
  }
});
