/**
 * The compaction-threshold confirmation opened from the context panel can be used where the
 * panel meets it.
 *
 * The panel behind the composer's context ring stays open while the confirmation its threshold's
 * menu opens is up, so it can return to the new threshold once the value is saved. The two
 * overlap wherever the window is narrow: the panel hangs up from the composer's right end and the
 * dialog sits in the middle (or, on a phone, rises as a bottom sheet under the panel). Each case
 * below picks a size in such a window and then works the dialog where the panel would be —
 * Save's right edge on a 1024-wide desktop, the threshold field on a phone — and checks that the
 * Agent's threshold changed to the saved value. While the panel painted above dialogs, the click
 * landed on the panel and nothing was saved.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const CONTEXT_WINDOW = 200000;
const START = 100000;

/** A conversation with one measured turn, a 200k window and the Agent's threshold at 100k. */
async function openConversation(page, user, lang) {
  await provisionAndLogin(page.request, user, P);
  await setAccountPrefs(page.request, { lang });
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects.projects[0].projectId}`;
  const model = {
    provider: "custom",
    modelId: "claude-4-8",
    apiKey: "sk-mock",
    baseUrl: MOCK,
    contextWindow: CONTEXT_WINDOW,
  };
  await expect(
    await page.request.put(`${project}/models`, { data: { defaultModel: model, models: [model] } }),
  ).toBeOK();
  await expect(
    await page.request.put(`${project}/agents/default_agent/config`, {
      data: { config: { compaction: { maxContextLength: START } } },
    }),
  ).toBeOK();
  const created = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { provider: "custom", modelId: "claude-4-8", approvalMode: "allow-all" },
  });
  await expect(created).toBeOK();
  const sessionId = (await created.json()).session.sessionId;
  await page.goto(`/chat/${sessionId}`);
  const input = page.locator("textarea").first();
  await input.fill("Help me set up the theme");
  await input.press("Enter");
  // The mock's default turn runs a command, so the panel has a measured context to draw.
  await expect(page.getByText("Command finished").first()).toBeVisible();
  return async () => {
    const res = await page.request.get(`${project}/agents/default_agent/config`);
    return (await res.json()).config.compaction?.maxContextLength;
  };
}

/** Opens the panel from the ring and picks 64k in its threshold's menu, which asks to confirm. */
async function proposeFromMenu(page, ring, words) {
  await page.getByRole("button", { name: ring }).click();
  const threshold = (size) =>
    page.getByRole("button", { name: `${words.threshold} ${size}`, exact: true });
  await threshold("100k").click();
  await page.getByRole("menuitemradio", { name: "64k", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: words.title });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("textbox")).toHaveValue("64000");
  return { dialog, threshold };
}

test.describe("desktop, 1024 wide", () => {
  test.use({ viewport: { width: 1024, height: 768 } });

  test("Save takes a click on its edge next to the panel and writes the picked threshold", async ({
    page,
  }) => {
    const saved = await openConversation(page, "ctdesktop", "en");
    const { dialog, threshold } = await proposeFromMenu(page, /^Context usage/, {
      threshold: "Compaction threshold",
      title: "Change the compaction threshold",
    });

    const save = dialog.getByRole("button", { name: "Save" });
    const box = await save.boundingBox();
    // The right edge: where the panel, hanging up from the composer's right end, meets the card.
    await save.click({ position: { x: box.width - 4, y: box.height / 2 }, timeout: 5000 });

    await expect(dialog).toBeHidden();
    await expect.poll(saved).toBe(64000);
    await expect(threshold("64k")).toBeVisible();
  });
});

test.describe("phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("the bottom sheet's field takes a typed threshold over the panel and saves it", async ({
    page,
  }) => {
    const saved = await openConversation(page, "ctphone", "zh");
    const { dialog } = await proposeFromMenu(page, /^上下文占用/, {
      threshold: "压缩阈值",
      title: "修改压缩阈值",
    });

    const field = dialog.getByRole("textbox");
    // The field's centre: on a phone the panel stands over the top of the sheet.
    await field.click({ timeout: 5000 });
    await field.fill("72000");
    await dialog.getByRole("button", { name: "保存" }).click({ timeout: 5000 });

    await expect(dialog).toBeHidden();
    await expect.poll(saved).toBe(72000);
  });
});
