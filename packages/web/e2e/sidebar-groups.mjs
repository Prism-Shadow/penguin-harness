/**
 * The sidebar's Workspace groups, found by what the sidebar shows: a header that folds the group
 * and carries its name, and the list of conversations under it.
 */

/** The header of the group named `label`: the button that folds it. */
const header = (sidebar, label) =>
  sidebar
    .locator("button[aria-expanded]")
    .filter({ has: sidebar.page().getByText(label, { exact: true }) });

/** One open group in the sidebar: its header, its rows and its "show more" button. */
export const workspaceGroup = (sidebar, label) =>
  header(sidebar, label).locator("xpath=ancestor::*[.//ul][1]");

/** Opens a group's menu. Its button shows only while the pointer is on the header. */
export async function openWorkspaceMenu(sidebar, label) {
  await header(sidebar, label).hover();
  await header(sidebar, label)
    .locator("xpath=..")
    .getByRole("button", { name: "工作区选项" })
    .click();
}
