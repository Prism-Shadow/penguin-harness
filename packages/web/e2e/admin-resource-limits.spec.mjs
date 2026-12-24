/**
 * The limits an administrator sets for everyone, on Settings › Network & limits.
 *
 * - Given the stored limits, each field shows its own; a value out of range is said on Save, which
 *   sends nothing while one stands.
 * - Given a field just written in, on this card and on the upload limits: a press on Reset or Save
 *   finds the button where it was. Reset puts the numbers back; Save marks each wrong field and puts
 *   the caret in the first.
 * - Saving one limit leaves the other as it was, and Restore defaults puts both back.
 * - A member has no such page: not in the list, not by its address, and not through the API.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

async function openLimits(page) {
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto("/settings/network#limits");
}

test("an administrator edits independent limits and restores the defaults", async ({ page }) => {
  await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
  const path = "/api/admin/settings";
  const stored = async () => (await (await page.request.get(path)).json()).settings;
  await expect(
    await page.request.put(path, { data: { terminalMaxOpen: 4, browserMaxOpen: 5 } }),
  ).toBeOK();
  await openLimits(page);
  const card = page.locator('[data-settings-anchor="limits"]');
  const terminals = card.getByRole("textbox", { name: "Maximum active terminals per user" });
  const tabs = card.getByRole("textbox", { name: "Maximum pages per built-in browser backend" });
  const save = card.getByRole("button", { name: "Save", exact: true });
  await expect(terminals).toHaveValue("4");
  await expect(tabs).toHaveValue("5");

  await tabs.fill("0");
  await expect(tabs).not.toHaveAttribute("aria-invalid", "true");
  await tabs.press("Tab");
  await expect(tabs).not.toHaveAttribute("aria-invalid", "true");
  await save.click();
  await expect(tabs).toHaveAttribute("aria-invalid", "true");
  await expect(tabs).toBeFocused();
  expect(await stored()).toMatchObject({ terminalMaxOpen: 4, browserMaxOpen: 5 });

  await tabs.fill("8");
  await save.click();
  await expect.poll(stored).toMatchObject({ terminalMaxOpen: 4, browserMaxOpen: 8 });

  await card.getByRole("button", { name: "Restore defaults" }).click();
  await save.click();
  await expect.poll(stored).toMatchObject({ terminalMaxOpen: 12, browserMaxOpen: 20 });
});

const CARDS = {
  uploads: ["Max attachment size (MB)", "Max total per message (MB)"],
  limits: ["Maximum active terminals per user", "Maximum pages per built-in browser backend"],
};
for (const pressed of ["Reset", "Save"]) {
  test(`${pressed} takes the press that leaves a field with a wrong number`, async ({ page }) => {
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await openLimits(page);
    for (const [anchor, names] of Object.entries(CARDS)) {
      const card = page.locator(`[data-settings-anchor="${anchor}"]`);
      const fields = names.map((name) => card.getByRole("textbox", { name }));
      await expect(fields[0]).toHaveValue(/\d/);
      const before = await Promise.all(fields.map((field) => field.inputValue()));
      for (const field of fields) await field.fill("0");
      const button = card.getByRole("button", { name: pressed, exact: true });
      await button.hover();
      // The row it stands in is measured: a pressed button itself is drawn a little smaller. At rest,
      // this card's row has unfolded and the last card's has folded.
      const row = card.locator('[data-slot="inset-group-footer"]');
      let y;
      await expect(async () => {
        ({ y } = await row.boundingBox());
        await page.waitForTimeout(200);
        expect((await row.boundingBox()).y).toBe(y);
      }).toPass();
      await page.mouse.down();
      // The field has lost the keyboard, and whatever that changes is drawn.
      await expect(fields[1]).not.toBeFocused();
      await page.evaluate(
        () => new Promise((done) => requestAnimationFrame(() => setTimeout(done))),
      );
      expect((await row.boundingBox()).y, `${pressed} on ${anchor}, held`).toBe(y);
      await page.mouse.up();
      if (pressed === "Reset") {
        for (const [i, field] of fields.entries()) await expect(field).toHaveValue(before[i]);
        continue;
      }
      for (const field of fields) await expect(field).toHaveAttribute("aria-invalid", "true");
      await expect(fields[0]).toBeFocused();
      await card.getByRole("button", { name: "Reset", exact: true }).click();
    }
  });
}

test("a member cannot reach server resource limits", async ({ page }) => {
  const user = "resourcelimitmember";
  await provisionAndLogin(page.request, user, "password123");
  await openLimits(page);
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(page.getByRole("link", { name: "Appearance", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Network & limits" })).toHaveCount(0);
  expect(
    (await page.request.put("/api/admin/settings", { data: { terminalMaxOpen: 2 } })).status(),
  ).toBe(403);
});
