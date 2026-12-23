/**
 * The actions of a page's header. Which of them stand in the row and which are behind its "…"
 * button depends on the room (the kit's page header), so a spec asks here for the one it wants.
 */
export async function pageAction(page, name) {
  const row = page.locator('[data-slot="page-header-actions"]').filter({ visible: true }).first();
  const shown = row.getByRole("button", { name, exact: true });
  const more = row.getByRole("button", { name: /^(更多操作|More actions)$/ });
  await shown.or(more).first().waitFor();
  if (await shown.isVisible()) return shown;
  await more.click();
  return page
    .getByRole("dialog", { name: /^(更多操作|More actions)$/ })
    .getByRole("button", { name, exact: true });
}
