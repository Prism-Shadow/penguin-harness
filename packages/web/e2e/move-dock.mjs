/** Moves a whole dock to the other edge, from the end of its "+" menu. `within`: the dock, the
 * conversation or the page that holds it. */
export async function moveDock(within) {
  await within.getByTestId("dock-add").filter({ visible: true }).first().click();
  const page = typeof within.page === "function" ? within.page() : within;
  await page.getByTestId("dock-move").click();
}
