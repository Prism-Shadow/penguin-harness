/**
 * Two machines can hold a Workspace at the same path. Given a conversation in each, the sidebar
 * lists every conversation once, under its own machine's heading; the one opened is the one
 * marked; and folding the other machine's Workspace leaves this machine's as it is.
 */
import { expect, test } from "@playwright/test";

for (const width of [1280, 390]) {
  test.describe(`${width}px`, () => {
    // The list waits while a mouse stands on it, and a phone's opens where it was pressed: a finger.
    const phone = width < 600;
    test.use({ viewport: { width, height: 840 }, hasTouch: phone });
    test("a conversation belongs to one workspace even when two machines use its path", async ({
      page,
    }) => {
      const press = (at) => (phone ? at.tap() : at.click());
      await page.goto("app.html?route=%2Fchat%2Fs-hooks-index&lang=en&theme=modern");
      const composer = page.locator('[data-slot="composer"] textarea:visible');
      await expect(composer).toBeVisible();
      const row = (id) => page.locator(`[data-session-id="${id}"]:visible`);
      const openList = async () => {
        if (phone) {
          await press(page.getByRole("banner").getByRole("button", { name: /^Chats/ }));
        }
        await expect(row("s-hooks-index")).toHaveCount(1);
      };
      await openList();
      await page.reload();
      await expect(composer).toBeVisible();
      await openList();
      const heading = (name) => page.getByRole("heading", { name, exact: true });
      await expect(heading("Workspaces")).toBeVisible();
      await expect(heading("gpu-box")).toHaveCount(0);
      const path = "/home/demo/projects/docs-expert";
      const groups = page
        .locator("[data-session-group]:visible")
        .filter({ hasText: "docs-expert" });
      await expect(groups).toHaveCount(1);
      const create = (owner) =>
        page.evaluate(
          async ({ owner, path }) => {
            const base = owner ? "/server/" + owner : "";
            const response = await fetch(
              base + "/api/projects/demo/agents/default_agent/sessions",
              {
                method: "POST",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({ workspace: path }),
              },
            );
            if (!response.ok) throw new Error("Session creation failed: " + response.status);
            return (await response.json()).session.sessionId;
          },
          { owner, path },
        );
      const remoteId = await create("gpu-box-a8f3c2");
      const localId = await create(null);
      await expect(heading("This machine")).toBeVisible();
      await expect(heading("gpu-box")).toBeVisible();
      await expect(groups).toHaveCount(2);
      const [local, remote] = [groups.nth(0), groups.nth(1)];
      await expect(row(remoteId)).toHaveCount(1);
      await expect(row(localId)).toHaveCount(1);
      await expect(remote.locator("[data-session-id]")).toHaveCount(1);
      await expect(remote.locator(`[data-session-id="${remoteId}"]`)).toBeVisible();
      await expect(local.locator(`[data-session-id="${localId}"]`)).toBeVisible();
      await press(row(remoteId));
      await expect(composer).toBeVisible();
      await openList();
      await expect(row(remoteId)).toHaveAttribute("aria-current", "page");
      const fold = remote.locator('[data-sidebar="menu-button"][aria-expanded]').first();
      await press(fold);
      await expect(fold).toHaveAttribute("aria-expanded", "false");
      await expect(row(remoteId)).toHaveCount(0);
      await press(row(localId));
      await expect(composer).toBeVisible();
      await openList();
      await expect(row(localId)).toHaveAttribute("aria-current", "page");
      await expect(fold).toHaveAttribute("aria-expanded", "false");
      await press(fold);
      await expect(row(remoteId)).toBeVisible();
    });
  });
}
