/**
 * The multimodal robot: a bot in a chat app that sees pictures, draws, and writes first.
 *
 * - Given a conversation, when the person fills in their Feishu app and turns the connection on,
 *   the conversation says the bot is connected.
 * - Given the bot is connected, when they send it a picture with a request in Feishu, the Agent
 *   sees the picture, has the Project's image model draw from it, and Feishu receives the words,
 *   the drawing and the notes the Agent wrote; the conversation shows the same exchange.
 * - Given a daily task on that conversation, when its time comes, a new drawing arrives in Feishu
 *   though nobody wrote there.
 *
 * Feishu is journey-feishu.mjs, reached through the bot's API domain; both models are scripted.
 */
import { randomBytes } from "node:crypto";
import { expect, test } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { startFeishu } from "./journey-feishu.mjs";
import { NIGHT, PHOTO, SUNRISE } from "./journey-pictures.mjs";
import { openProject } from "./journey-project.mjs";
import { FIRST_RUN_MS, createDailyTask, openTool } from "./journey-tools.mjs";

// A step that finds nothing to act on fails there, not when the whole journey runs out of time.
test.use({ actionTimeout: 20_000 });

test("a Feishu bot draws from the picture it is sent, and later writes first", async ({ page }) => {
  test.setTimeout(180_000);
  // An Agent's `penguin tools` runs with the administrator's access, so in a Project the
  // administrator is not in it is refused: the owner here is the administrator.
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  await setAccountPrefs(page.request, { lang: "en" });
  const project = await openProject(page, "journey_robot", {
    imageModel: { provider: "custom", modelId: "gpt-image-mock" },
  });
  const app = { appId: `cli_${randomBytes(8).toString("hex")}`, appSecret: "robot-secret" };
  const feishu = await startFeishu(app);
  /** What the bot sent since `from`: its words joined, and each picture and file. */
  const received = (from) => {
    const messages = feishu.sent.slice(from);
    return {
      words: messages.map((message) => message.text ?? "").join("\n"),
      pictures: messages.filter((message) => message.type === "image").map(({ data }) => data),
      files: messages.filter((message) => message.type === "file"),
    };
  };
  try {
    await page.goto("/chat/new");
    await page
      .getByRole("textbox", { name: /^Type a message/ })
      .fill("You are my journey robot in Feishu");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByText("Ready. Send me a picture")).toBeVisible();

    await openTool(page, "Remote control");
    await page.getByRole("textbox", { name: "App ID" }).fill(app.appId);
    await page.getByLabel("App Secret").fill(app.appSecret);
    await page.getByRole("textbox", { name: "API domain" }).fill(feishu.origin);
    await page.getByRole("button", { name: "Save", exact: true }).click();
    await page.getByRole("switch", { name: "Enable connection" }).click();
    await expect(page.getByText("Connected", { exact: true })).toBeVisible();

    feishu.say("Dear journey robot: draw this hill at night", PHOTO);
    await expect.poll(() => received(0).files.length, { timeout: 60_000 }).toBe(1);
    const drawn = received(0);
    expect(drawn.words).toContain("Your picture is 320 by 240. I drew ");
    expect(drawn.pictures).toEqual([NIGHT]);
    expect(drawn.files[0].name).toBe("notes.md");
    expect(drawn.files[0].data.toString("utf8")).toContain("on a clear night");
    await expect(page.getByText("Dear journey robot: draw this hill at night")).toBeVisible();
    await expect(page.getByText("Your picture is 320 by 240.")).toBeVisible();

    const before = feishu.sent.length;
    await createDailyTask(page, {
      name: "good_morning",
      prompt: "Good morning, journey robot: draw the hill at sunrise",
    });
    await expect
      .poll(() => received(before).files.length, { timeout: FIRST_RUN_MS, intervals: [500] })
      .toBe(1);
    expect(received(before).words).toContain("I drew ");
    expect(received(before).pictures).toEqual([SUNRISE]);
    await expect(
      page.getByText("Good morning, journey robot: draw the hill at sunrise"),
    ).toBeVisible();
  } finally {
    await project.remove();
    await feishu.close();
  }
});
