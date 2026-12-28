/**
 * What the journey specs do in a conversation's dock, by the names a person reads there: open one
 * of its tools, and set up a scheduled task by hand.
 */
import { expect } from "@playwright/test";

/** Opens a tool of the conversation on screen: from its Shortcuts, or beside the panel in view. */
export async function openTool(page, name) {
  const shortcuts = page.getByRole("button", { name: "Shortcuts", exact: true });
  const beside = page.getByRole("button", { name: "Add panel", exact: true });
  await expect(shortcuts.or(beside)).toBeVisible();
  if (await beside.isVisible()) {
    await beside.click();
    await page.getByRole("menuitem", { name, exact: true }).click();
    return;
  }
  await shortcuts.click();
  await page.getByTestId("dock-launcher").getByRole("button", { name, exact: true }).click();
}

/**
 * Creates a daily task that sends `prompt` to this conversation, first at the next full minute:
 * the soonest time the form can name. The scheduler looks every 30 seconds, so a spec waits for
 * the run at most FIRST_RUN_MS.
 */
export async function createDailyTask(page, { name, prompt }) {
  await openTool(page, "Scheduled tasks");
  await page.getByRole("button", { name: "Create manually", exact: true }).click();
  const form = page.getByRole("dialog", { name: "New scheduled task" });
  await form.getByRole("textbox", { name: "Name" }).fill(name);
  await form.getByRole("textbox", { name: "Period" }).fill("1d");
  await form.getByRole("textbox", { name: "Prompt" }).fill(prompt);

  await form.getByRole("button", { name: /^Start at/ }).click();
  const picker = page.getByRole("dialog", { name: "Start at" });
  await picker.getByRole("button", { name: "Today", exact: true }).click();
  await picker.getByRole("button", { name: /^Time/ }).click();
  // Ten seconds are left to finish the form. A start that is already past, which today at 00:00
  // is just before midnight, costs a daily task nothing: it runs at that time tomorrow.
  const start = new Date(Date.now() + 70_000);
  const turn = async (wheel, value, keys) => {
    const spin = picker.getByRole("spinbutton", { name: wheel, exact: true });
    await spin.focus();
    await page.keyboard.type(keys);
    await expect(spin).toHaveAttribute("aria-valuenow", String(value));
  };
  const two = (n) => String(n).padStart(2, "0");
  const [hour, afternoon] = [start.getHours(), start.getHours() >= 12];
  await turn("Hour", hour % 12 || 12, String(hour % 12 || 12));
  await turn("Minute", start.getMinutes(), two(start.getMinutes()));
  await turn("AM/PM", afternoon ? 1 : 0, afternoon ? "P" : "A");
  await picker.getByRole("button", { name: "Done", exact: true }).click();

  await form.getByRole("button", { name: "Create", exact: true }).click();
  await expect(form).toHaveCount(0);
  await expect(page.getByRole("listitem").filter({ hasText: name })).toContainText(
    `Every day at ${two(hour)}:${two(start.getMinutes())}`,
  );
}

/** The longest a task of createDailyTask takes: 70 seconds, one look of the scheduler, the run. */
export const FIRST_RUN_MS = 110_000;
