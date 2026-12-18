/** Match the Workspace's toggle label, even when a conversation has the same title. */
export function workspaceHeader(sidebar, label) {
  return sidebar
    .locator("button[aria-expanded]")
    .filter({ has: sidebar.page().getByText(label, { exact: true }) })
    .locator("..")
    .filter({ has: sidebar.page().locator("[data-workspace-actions]") });
}

/** The group's conversation list shares a parent with its header. */
export function groupRows(sidebar, label) {
  return workspaceHeader(sidebar, label).locator("..").getByTestId("session-row");
}
