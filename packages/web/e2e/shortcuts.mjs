import { expect } from "@playwright/test";

/**
 * A conversation's Shortcuts button, on screen. In a narrow conversation (a phone) the ball waits
 * tucked into a handle at the edge: the handle brings it out first. `name` is the button's own
 * name in the page's language.
 */
export async function shortcutsButton(scope, name = "Shortcuts") {
  const button = scope.getByRole("button", { name, exact: true });
  const handle = scope.locator('[data-slot="floating-ball-handle"]:not([inert])');
  await expect(button.or(handle).first()).toBeVisible();
  if (await handle.isVisible()) await handle.click();
  await expect(button).toBeVisible();
  return button;
}
