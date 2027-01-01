/**
 * The scenario "One sentence, one finance app" (walks/plugin-app.mjs), with a scripted model, in
 * both languages.
 *
 * Beyond the walk: the blank to type over is selected already, the page is never loaded again between the first sentence and the changed app,
 * and "Publish App" offers what was just built.
 */
import { expect, test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";
import { WORDS as CONVERSATION } from "./walks/conversation.mjs";
import { runWalk } from "./walks/run-walk.mjs";
import * as walk from "./walks/plugin-app.mjs";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000, viewport: { width: 1440, height: 900 } });

const PUBLISH = { en: "Publish App", zh: "发布应用" };

for (const lang of ["en", "zh"])
  test(`one sentence makes an app that changes while it is open and can be published (${lang})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    // Linking a package into the server is an administrator's right, so the owner of this
    // installation walks it, in a Project of its own.
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    // An app's entries outlive its uninstall and its Project, and would be there in a second run.
    const run = Date.now().toString(36);
    const project = await openProject(page, `journey_app_${lang}_${run}`);
    try {
      await runWalk(
        {
          ...walk,
          async prepare(ctx) {
            await walk.prepare(ctx);
            await page.evaluate(() => (window.stillTheSamePage = true));
          },
          steps: [
            async (ctx) => {
              await walk.steps[0](ctx);
              const box = page.getByRole("textbox", { name: CONVERSATION[lang].message });
              const selected = () =>
                box.evaluate((field) =>
                  field.value.slice(field.selectionStart, field.selectionEnd),
                );
              await expect.poll(selected).toBe(walk.WORDS[lang].blank);
            },
            ...walk.steps.slice(1),
          ],
          async cleanUp(ctx) {
            expect(await page.evaluate(() => window.stillTheSamePage)).toBe(true);
            await page.goto("/chat/new");
            await page.getByRole("button", { name: PUBLISH[lang], exact: true }).click();
            await page.getByText("General Agent / money-book").click();
            await expect(
              page.getByRole("textbox", { name: CONVERSATION[lang].message }),
            ).toHaveValue(new RegExp(walk.WORDS[lang].app));
            await walk.cleanUp(ctx);
          },
        },
        { page, context, lang, project, waitMs: 90_000 },
      );
    } finally {
      // The package was linked into the server, which the rest of the suite shares.
      await page.request.delete(
        `/api/projects/${project.projectId}/plugins/installed?specifier=money-book`,
      );
      await project.remove();
    }
  });
