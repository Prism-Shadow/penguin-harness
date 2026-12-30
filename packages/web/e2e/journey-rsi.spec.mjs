/**
 * The scenario "An Agent that improves itself" (walks/self-improving-agent.mjs), with a scripted
 * model, in both languages, for a member who is no administrator.
 *
 * Beyond the walk: the conversation behind the Optimize task is one press away and says what
 * was kept.
 */
import { expect, test } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";
import { runWalk } from "./walks/run-walk.mjs";
import { openBenchmark, openWorkbench, task } from "./walks/self-evolution-workbench.mjs";
import * as walk from "./walks/self-improving-agent.mjs";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000, viewport: { width: 1440, height: 900 } });

const SPEC = {
  en: { openChat: "Open chat", kept: "Kept version 2: its score is higher." },
  zh: { openChat: "打开对话", kept: "保留了第 2 版：分数更高。" },
};

for (const lang of ["en", "zh"])
  test(`an Agent is scored on a Benchmark and its next version scores higher (${lang})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    const user = `journeyrsi${lang}`;
    await provisionAndLogin(page.request, user, "password123");
    await setAccountPrefs(page.request, { lang });
    const project = await openProject(page, `${user}-rsi`);
    try {
      await runWalk(
        {
          ...walk,
          async cleanUp(ctx) {
            const workbench = await openWorkbench(ctx);
            await openBenchmark(ctx, workbench, walk.WORDS[lang].benchmark);
            await task(ctx, workbench, "optimize")
              .getByRole("button", { name: SPEC[lang].openChat })
              .click();
            await expect(page.getByText(SPEC[lang].kept)).toBeVisible();
            await walk.cleanUp(ctx);
          },
        },
        { page, context, lang, project, waitMs: 60_000 },
      );
    } finally {
      await project.remove();
    }
  });
