import { expect } from "@playwright/test";

const isAnswer = (request) =>
  request.method() === "POST" && /\/approvals\/[^/]+$/.test(new URL(request.url()).pathname);

/**
 * Answers a question by its `button` ("允许", "拒绝"). A press counts once the question has stood in
 * one place for a moment (src/lib/stood.ts), so it is given again until the answer is on its way,
 * and never after: the next question may stand on the same button.
 */
export async function answer(button) {
  const page = button.page();
  let sent = false;
  const note = (request) => {
    sent ||= isAnswer(request);
  };
  page.on("request", note);
  try {
    await expect(async () => {
      if (!sent) await button.click({ timeout: 1000 });
      await expect.poll(() => sent, { timeout: 1000 }).toBe(true);
    }).toPass();
  } finally {
    page.off("request", note);
  }
}
