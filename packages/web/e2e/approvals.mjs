import { expect } from "@playwright/test";

/**
 * Answers a question by its `button` ("允许", "拒绝"). A press counts once the question has stood in
 * one place for a moment (src/lib/stood.ts), so it is given again until the answer is on its way.
 */
export async function answer(button) {
  const sent = (r) =>
    r.method() === "POST" && /\/approvals\/[^/]+$/.test(new URL(r.url()).pathname);
  await expect(async () => {
    await Promise.all([
      button.page().waitForRequest(sent, { timeout: 1000 }),
      button.click({ timeout: 1000 }),
    ]);
  }).toPass();
}
