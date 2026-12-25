/**
 * A press on an approval's Allow or Deny, given when it counts: a question is answered from the
 * moment on that it has stood in one place for 700 ms (`STOOD_MS` in
 * packages/ui/src/components/chat/approval-block/stood.ts).
 */
import { expect } from "@playwright/test";

/** STOOD_MS, and what the page may take to notice that the buttons have moved. */
const STANDS_MS = 1000;

export async function answer(button) {
  let place = "";
  let since = 0;
  await expect(button).toBeVisible();
  await expect
    .poll(
      async () => {
        const now = JSON.stringify(await button.boundingBox());
        if (now !== place) [place, since] = [now, Date.now()];
        return Date.now() - since;
      },
      { intervals: [100], message: "the question stands in one place" },
    )
    .toBeGreaterThanOrEqual(STANDS_MS);
  await button.click();
}
