/**
 * Parked draft conversations (draft-sessions.ts): typing in the new-chat composer and
 * clicking "New chat" again parks the text as a draft row in the sidebar list; opening
 * the row resumes the full draft at /chat/draft-…; sending it creates the real session
 * and removes the row; deleting from the row's hover action discards it after a confirm.
 *
 * Given a page that has just opened, when New chat is pressed and the model list arrives before the
 * page changes, then the words stand in the sidebar alone, also after a reload: the page that goes
 * away saves once more, and not into the slot that was emptied.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin, userFor } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "parkuser";
const P = "password123";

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
  const draftGroup = page.getByRole("button", { name: "草稿", exact: true });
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
  await expect(page).toHaveURL(/\/chat\/new/);
  await expect(visibleComposer).toHaveCount(1); // the conversation has faded out
  await ta.fill("second parked draft");
  await page.getByRole("button", { name: "新建对话" }).first().click();
  const row2 = page.getByText("second parked draft").first();
  await expect(row2).toBeVisible();
  await row2.hover();
  await page.getByRole("button", { name: "删除草稿" }).first().click();
  await page.getByRole("alertdialog").getByRole("button", { name: "删除", exact: true }).click();
  await expect(page.getByText("second parked draft")).toHaveCount(0);
});

test("New chat on a page that still loads leaves its words in the sidebar alone", async ({
  page,
}) => {
  await provisionAndLogin(page.request, userFor("draftlate"), P);
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "en" });
  const project = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0];
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${BASE}/api/projects/${project.projectId}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  // The model list reaches the page at the moment its words are parked.
  const isModels = ({ method, path }) => method === "GET" && /\/models(\?|$)/.test(path);
  const { answerLate, nextCall } = await watchSocket(page);
  let park;
  const parked = new Promise((resolve) => (park = resolve));
  answerLate(isModels, () => parked);
  await page.exposeFunction("wordsParked", () => park());
  await page.addInitScript(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key, value) {
      setItem.call(this, key, value);
      if (key.startsWith("penguin.chatDrafts.")) void window.wordsParked();
    };
  });
  const asked = nextCall(isModels);
  await page.goto(`${BASE}/chat/new`);
  const box = page.locator('[data-pane] [data-slot="composer"] textarea').filter({ visible: true });
  await box.fill("typed too early");
  await asked;
  await page.getByRole("button", { name: "New chat" }).first().click();

  const row = page.getByRole("button", { name: "typed too early", exact: true });
  const isParkedAlone = async () => {
    await expect(row).toHaveCount(1);
    await expect(box).toHaveCount(1); // the page before it has faded out
    await expect(box).toHaveValue("");
  };
  await isParkedAlone();
  // Longer than the page and the account take to save a draft.
  await page.waitForTimeout(2_500);
  await isParkedAlone();
  await page.reload();
  await isParkedAlone();
});
