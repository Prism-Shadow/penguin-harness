/**
 * The multimodal robot: walks/robots.mjs in both languages, with Feishu played by journey-feishu.mjs
 * (reached through the bot's API domain) and both models scripted.
 *
 * Beyond what the walk sees, the Agent was given the picture itself, not only its name: it knows
 * its size, the image model drew from it, and Feishu received what that model returned.
 */
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { startFeishu } from "./journey-feishu.mjs";
import { NIGHT, SUNRISE } from "./journey-pictures.mjs";
import { openProject } from "./journey-project.mjs";
import * as robots from "./walks/robots.mjs";
import { runWalk } from "./walks/run-walk.mjs";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000, viewport: { width: 1440, height: 900 } });

for (const lang of ["en", "zh"]) {
  test(`a Feishu bot draws from the picture it is sent, and later writes first (${lang})`, async ({
    page,
    context,
  }) => {
    test.setTimeout(300_000);
    // An Agent's `penguin tools` runs with the administrator's access, so in a Project the
    // administrator is not in it is refused: the owner here is the administrator.
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang });
    const project = await openProject(page, `journey_robot_${lang}`, {
      imageModel: { provider: "custom", modelId: "gpt-image-mock" },
    });
    const app = { appId: `cli_${randomBytes(8).toString("hex")}`, appSecret: "robot-secret" };
    const feishu = { ...app, ...(await startFeishu(app)) };
    try {
      await runWalk(robots, {
        page,
        context,
        lang,
        project: project.projectId,
        waitMs: 60_000,
        feishu,
        imageRequests: async () =>
          (await page.request.get(`${process.env.MOCK_URL}/v1/images`)).json(),
      });
      const { sent } = feishu;
      expect(sent.map(({ text }) => text ?? "").join("\n")).toContain(
        "Your picture is 1200 by 900.",
      );
      expect(sent.filter(({ type }) => type === "image").map(({ data }) => data)).toEqual([
        NIGHT,
        SUNRISE,
      ]);
      const note = sent.find(({ name }) => name === "note.md");
      expect(note.data.toString("utf8")).toContain("on a clear night");
    } finally {
      await project.remove();
      await feishu.close();
    }
  });
}
