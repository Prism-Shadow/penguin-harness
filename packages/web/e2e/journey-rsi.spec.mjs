/**
 * The home page's "an Agent that is not good enough gets better" example, on the Benchmark every
 * Project ships with.
 *
 * - Given the Self-Evolution Workbench, when the person evaluates their Agent on a Benchmark,
 *   the score is on that Benchmark's page.
 * - Given that score is the baseline, when they start Optimize with the preset method, the
 *   Agent's next version is listed with its higher score, and the conversation says what was kept.
 */
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000 });

test("an Agent is scored on a Benchmark and its optimized version scores higher", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await provisionAndLogin(page.request, "journeyrsi", "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const project = await openProject(page, "journeyrsi-rsi");
  try {
    await page.goto("/apps");
    await page.locator('li[data-app="default_agent/benchmark"] > button').click();
    const app = page.frameLocator("iframe[src*='/workbenches/benchmark/ui/']:visible");
    const openBenchmark = async () => {
      await app.getByText("Example Benchmark", { exact: true }).click();
      await expect(app.getByRole("button", { name: "Back to list" })).toBeVisible();
    };
    await openBenchmark();
    /** The evaluations of the model under test; the Benchmark also ships sample ones. */
    const scored = app.getByRole("row").filter({ hasText: "claude-4-8" });
    const start = async (verb) => {
      await app.getByRole("button", { name: "Use", exact: true }).click();
      const form = app.getByRole("dialog");
      await form.getByRole("button", { name: verb, exact: true }).click();
      const model = form.getByRole("button", { name: /^Tested agent's model/ });
      if (!/claude-4-8/.test(await model.innerText())) {
        await model.click();
        await app.getByRole("option", { name: /claude-4-8/ }).click();
      }
      await form.getByRole("button", { name: "Start", exact: true }).click();
      await expect(form).toHaveCount(0);
    };

    /**
     * Opens the Benchmark again until it lists `count` scores. The pinned rsi-workbench 0.2.1 can
     * miss a finished run on an open page; https://github.com/Prism-Shadow/penguin-harness-rsi-platform/pull/13
     * fixes that. Once the pin in packages/server/package.json has it, wait for `scored` alone.
     */
    const scores = (count) =>
      expect(async () => {
        await app.getByRole("button", { name: "Back to list" }).click();
        await openBenchmark();
        await expect(scored).toHaveCount(count, { timeout: 2_000 });
      }).toPass({ timeout: 90_000 });

    await start("Evaluate");
    await scores(1);
    await expect(scored).toContainText("v1");
    await expect(scored).toContainText("50");

    await start("Optimize");
    await scores(2);
    await expect(scored.filter({ hasText: "v2" })).toContainText("85");
    await app
      .getByRole("listitem")
      .filter({ hasText: "Optimize ·" })
      .getByRole("button", { name: "Open chat" })
      .click();
    await expect(page.getByText("Kept version 2: its score is higher.")).toBeVisible();
  } finally {
    await project.remove();
  }
});
