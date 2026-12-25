/**
 * A create dialog needs only a name: the id is made from it, and stands folded under Details.
 *
 * - Create with nothing typed asks for the name, not for an id.
 * - A named Project is created with an id made from the name, which the person never saw.
 * - A second one of the same name gets a number behind its id.
 * - A typed id that is refused has the reason under it, and Details stays open while it is mended.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const U = `names_${Date.now().toString(36)}`;

test("a new Project takes only a name, and a refused id unfolds with its reason", async ({
  page,
}) => {
  await provisionAndLogin(page.request, U, "password123");
  const projects = async () =>
    (await (await page.request.get(`${BASE}/api/projects`)).json()).projects;
  // None of these Projects has a model: the first-run guide would stand over the page.
  await page.addInitScript(
    (ids) => localStorage.setItem("penguin.modelOnboardingDismissed", JSON.stringify(ids)),
    [(await projects())[0].projectId, `${U}-harbour_notes`, `${U}-harbour_notes_2`],
  );
  await page.setViewportSize({ width: 1280, height: 800 });
  // Not /chat: it moves on to /chat/new a moment later, and the address holds the open dialog.
  await page.goto(`${BASE}/agents`);
  const dialog = page.getByRole("dialog", { name: "新建 Project" });
  const open = async () => {
    // The switcher at the sidebar's head.
    await page
      .locator('aside [data-sidebar="header"] button[aria-haspopup="menu"]')
      .first()
      .click();
    await page.getByRole("menuitem", { name: "新建 Project" }).click();
    await expect(dialog).toBeVisible();
  };
  const create = dialog.getByRole("button", { name: "创建", exact: true });
  const id = dialog.getByLabel("Project id");

  await open();
  await create.click();
  await expect(dialog.getByText("请填写 Project 名称。")).toBeVisible();
  await expect(id).toHaveCount(0);
  await dialog.getByLabel("显示名").fill("Harbour notes");
  await create.click();
  await expect(dialog).toHaveCount(0);
  const made = (await projects()).find((p) => p.name === "Harbour notes");
  expect(made.projectId).toBe(`${U}-harbour_notes`);

  await open();
  await dialog.getByLabel("显示名").fill("Harbour notes");
  await create.click();
  await expect(dialog).toHaveCount(0);
  expect((await projects()).map((p) => p.projectId)).toContain(`${U}-harbour_notes_2`);

  await open();
  await dialog.getByLabel("显示名").fill("Harbour notes again");
  await dialog.getByRole("button", { name: "详细", exact: true }).click();
  await id.fill(made.projectId.slice(U.length + 1));
  await create.click();
  await expect(id).toHaveAttribute("aria-invalid", "true");
  await expect(dialog.getByText("该 Project id 已被占用。")).toBeVisible();
  await id.pressSequentially("abc");
  await expect(id).toHaveValue(/abc/);
});
