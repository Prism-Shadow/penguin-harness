/**
 * The permission button shows a pick the moment it is made, while the change to the conversation
 * is still being saved. A message sent in between runs no looser than the button shows.
 *
 * - Given a conversation that lets every command run, and "always ask" just picked there, when a
 *   message is sent before that is saved and the save is refused in the end, the message's command
 *   waits for the person all the same, and the button shows what the conversation is on by then.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { composer, mockProject, send, sentMessages } from "./home-send.mjs";

const isPatch = (call) => call.method === "PATCH" && /\/sessions\/[^/]+$/.test(call.path);

test("a message sent beside a pick that is never saved goes by the pick", async ({ page }) => {
  const project = await mockProject(page, "pickthensend");
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" },
  });
  const { session } = await created.json();
  const frames = await watchSocket(page);
  const saved = Promise.withResolvers();
  frames.answer("PATCH", `/api/sessions/${session.sessionId}`, async () => {
    await saved.promise;
    return { status: 500, body: { error: { code: "internal", message: "not saved" } } };
  });
  await page.goto(`/chat/${session.sessionId}`);
  await expect(composer(page)).toBeFocused();
  const button = page.getByRole("button", { name: /^权限/ });
  await expect(button).toHaveAccessibleName(/全部放行/);

  const picked = frames.nextCall(isPatch);
  await button.click();
  await page.getByRole("menuitemradio", { name: /总是询问/ }).click();
  await picked;
  await expect(button).toHaveAccessibleName(/总是询问/);
  await composer(page).click();
  await page.keyboard.type("list the files");
  await expect(send(page)).toBeEnabled();
  await page.keyboard.press("Enter");

  await expect(page.getByRole("button", { name: "仅本次允许", exact: true })).toBeVisible();
  await expect(sentMessages(page)).toHaveText("list the files");
  saved.resolve();
  await expect(button).toBeEnabled();
  await expect(button).toHaveAccessibleName(/总是询问/);
});
