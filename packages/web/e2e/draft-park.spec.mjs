/**
 * Parked draft conversations (draft-sessions.ts): typing in the new-chat composer and
 * clicking "New chat" again parks the text as a draft row in the sidebar list; opening
 * the row resumes the full draft at /chat/draft-…; sending it creates the real session
 * and removes the row; deleting from the row's hover action discards it after a confirm.
 *
 * Given goal mode with a budget, a Skill and a picture in New chat and nothing typed, when a
 * conversation is opened and Back pressed, or the page loaded again, then all of them are there.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin, userFor } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "parkuser";
const P = "password123";
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

test("new-chat click parks typed text as a sendable draft conversation", async ({ page }) => {
  await provisionAndLogin(page.request, userFor(U), P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [
        {
          provider: "custom",
          modelId: "claude-4-8",
          apiKey: "sk-mock",
          baseUrl: MOCK,
          contextWindow: 200000,
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  await page.goto(`${BASE}/chat/new`);
  // The box of the page that is shown; another one takes what is typed on the way to a new chat.
  const ta = page.locator('[data-pane] [data-slot="composer"] textarea').filter({ visible: true });
  await ta.waitFor();
  await ta.fill("draft to park: build me a metronome");
  const visibleComposer = page.locator("[data-workspace-page][data-pane]:visible");
  await visibleComposer.locator('input[type="file"]:not([accept])').setInputFiles({
    name: "metronome-notes.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Keep the score."),
  });
  const attached = () => visibleComposer.getByText("metronome-notes.txt", { exact: true });
  await expect(attached()).toBeVisible();

  // Clicking "New chat" parks the typed text: a 草稿 group appears with the row, and the
  // composer comes back empty.
  await page.getByRole("button", { name: "新建对话" }).first().click();
  const draftGroup = page.getByRole("button", { name: /折叠|展开/ }).filter({ hasText: "草稿" });
  await expect(draftGroup).toBeVisible();
  const row = page.getByText("draft to park: build me a metronome").first();
  await expect(row).toBeVisible();
  await expect(ta).toHaveValue("");
  await expect(attached()).toHaveCount(0);

  // Opening the row resumes the draft (route /chat/draft-…, text restored).
  await row.click();
  await expect(page).toHaveURL(/\/chat\/draft-[0-9a-f]{8}$/);
  await expect(visibleComposer).toHaveCount(1); // the page before it has faded out
  await expect(ta).toHaveValue("draft to park: build me a metronome");

  await expect(attached()).toBeVisible();

  // A message goes once its files are up (until then the composer says so and keeps it).
  await expect(visibleComposer.locator('[data-slot="attachment"]')).toHaveAttribute(
    "data-state",
    "done",
  );

  // Sending converts it into a real session and the draft row disappears.
  await page.getByRole("button", { name: "发送", exact: true }).click();
  await expect(page).toHaveURL(/\/chat\/session-/, { timeout: 15_000 });
  await expect(page.getByText("draft to park: build me a metronome").first()).toBeVisible(); // the sent message
  await expect(draftGroup).toHaveCount(0); // group hides once the list is empty

  // Park another one and delete it from the row (confirm dialog).
  await page.getByRole("button", { name: "新建对话" }).first().click();
  // New chat is there, and the conversation before it has faded out.
  await expect(page.getByRole("button", { name: "构建新应用" }).last()).toBeVisible();
  const emptyBox = page.getByPlaceholder(/输入消息/).filter({ visible: true });
  await expect(emptyBox).toHaveCount(1);
  await emptyBox.fill("second parked draft");
  await page.getByRole("button", { name: "新建对话" }).first().click();
  const row2 = page.getByText("second parked draft").first();
  await expect(row2).toBeVisible();
  await row2.hover();
  await page.getByRole("button", { name: "删除草稿" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.getByText("second parked draft")).toHaveCount(0);
});

test("what is set in New chat stays over a visit to a conversation", async ({ page }) => {
  await provisionAndLogin(page.request, userFor("draftkeeps"), P);
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "en" });
  const project = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0];
  const model = { provider: "custom", modelId: "claude-4-8" };
  const api = `${BASE}/api/projects/${project.projectId}`;
  const put = await page.request.put(`${api}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const made = await page.request.post(`${api}/agents/default_agent/sessions`, { data: model });
  const { sessionId } = (await made.json()).session;

  await page.goto(`${BASE}/chat/new`);
  const pane = page.locator("[data-workspace-page][data-pane]:visible");
  const box = pane.locator('[data-slot="composer"]');
  await box.getByRole("button", { name: "More input options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Goal mode/ }).click();
  await box.getByRole("button", { name: "Budget unlimited" }).click();
  await page.getByRole("textbox", { name: "Token budget" }).fill("500k");
  await page.getByRole("textbox", { name: "Token budget" }).press("Enter");
  await box.locator("textarea").fill("/agent-initialization");
  await page.getByRole("option", { name: /^\/agent-initialization/ }).click();
  await expect(box.locator("textarea")).toHaveValue("");
  // The input behind "Add images", which stands beside the box.
  await pane
    .locator('input[type="file"][accept="image/*"]:not([data-slot="composer"] *)')
    .setInputFiles({ name: "chart.png", mimeType: "image/png", buffer: PNG });

  const allThere = async () => {
    await expect(box.getByRole("button", { name: "Budget 500k" })).toBeVisible();
    await expect(box.getByText("agent-initialization", { exact: true })).toBeVisible();
    await expect(box.locator('[data-slot="attachment-media"] img')).toBeVisible();
    await expect(box.locator("textarea")).toHaveValue("");
  };
  await allThere();
  await page.locator(`[data-session-id="${sessionId}"]`).first().click();
  await expect(page).toHaveURL(new RegExp(sessionId));
  await page.goBack();
  await expect(page).toHaveURL(/\/chat\/new$/);
  await allThere();
  await page.reload();
  await allThere();
});
