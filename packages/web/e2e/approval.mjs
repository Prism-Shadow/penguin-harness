/**
 * A press on an approval's Allow or Deny, given when it counts: 700 ms after the buttons came up
 * (`STOOD_MS` in packages/ui/src/components/chat/approval-block/approval-block.tsx).
 */
import { expect } from "@playwright/test";

export async function answer(button) {
  await expect(button).toBeVisible();
  await button.page().waitForTimeout(700);
  await button.click();
}
