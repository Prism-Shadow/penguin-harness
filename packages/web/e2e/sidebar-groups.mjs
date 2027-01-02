/**
 * One group of the sidebar's conversation list, found the way a person does: by the name on its
 * header. The block is the nearest box around that name that holds rows, so it follows the
 * layout's structure and none of its classes.
 */
export const groupBlock = (sidebar, label) =>
  sidebar.getByText(label, { exact: true }).locator("xpath=ancestor::div[.//li][1]");

/** The conversation rows inside one group's block. */
export const groupRows = (sidebar, label) => groupBlock(sidebar, label).locator("li");
