import { expect } from "@playwright/test";

/**
 * Answers a question by its `button` ("允许", "拒绝"). A press counts once the question has stood in
 * one place for a moment (src/lib/stood.ts), so it is given again until this very button is gone or
 * waits for its answer to arrive; the button of a next question is never pressed.
 */
export async function answer(button) {
  const asked = await button.elementHandle();
  const open = () =>
    asked.evaluate((el) => el.isConnected && el.getAttribute("aria-disabled") !== "true");
  await expect(async () => {
    if (await open()) await asked.click({ timeout: 1000 });
    expect(await open(), "the question still waits").toBe(false);
  }).toPass({ intervals: [800] });
}
