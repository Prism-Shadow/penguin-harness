/**
 * The scenario "A support Agent that builds itself" (walks/support-agent.mjs), with a scripted
 * model, in both languages. The script teaches the new Agent
 * a section of the uploaded document a round, so the scores rise and the last answer is right
 * only when the document, the Agent's own files and the scoreboard all reached each other.
 */
import { test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { openProject } from "./journey-project.mjs";
import { runWalk } from "./walks/run-walk.mjs";
import * as walk from "./walks/support-agent.mjs";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000, viewport: { width: 1440, height: 900 } });

for (const lang of ["en", "zh"])
  test(`a document and one sentence make a support Agent whose scores rise (${lang})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(180_000);
    // An Agent's own shell speaks for the owner of this installation, who alone can have it
    // create an Agent, so the owner walks it, in a Project of its own.
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    const project = await openProject(page, `journey_support_${lang}`);
    try {
      await runWalk(walk, { page, context, lang, project, waitMs: 90_000 });
    } finally {
      await project.remove();
    }
  });
