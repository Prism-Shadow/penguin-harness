import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

/**
 * The composer sends exactly what was typed (design 06, 「输入框的 Markdown 高亮」): typed at the
 * keyboard, pasted, or composed through an IME, the message that lands in the conversation is the
 * draft character for character.
 *
 * On `ui-rewrite` the conversation composer is the kit's PromptInput, whose text body is a plain
 * textarea: the Markdown highlight drawn over it (`[data-slot="composer-highlight"]`, the old
 * Composer's composer-text.tsx) was not carried over. What this spec still guards is the half of
 * that design every composer must keep, the verbatim send. The highlight's own cases (the caret
 * over inline code, the layer wrapping and scrolling with the text, emphasis slanting in faces
 * without an italic) went with the layer; they come back with it if the kit composer gets one.
 */

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;

/** Drafts a Markdown round trip would rewrite; lines are joined with Shift+Enter. */
const DRAFTS = [
  ["* not a list item", "2*3*4 and def f(*args, **kwargs)"],
  ["copy C:\\temp\\*.txt", "x \\* y"],
  ["3. foo", "5. bar", "+ a", "* b"],
  ["# comment in a shell snippet", "> quoted", "- **bold** item and `code`"],
];

async function openSession(page, user) {
  await provisionAndLogin(page.request, user, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects[0].projectId;
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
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
  expect(models.ok()).toBeTruthy();
  const { session } = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8" },
    })
  ).json();
  await page.goto(`${BASE}/chat/${session.sessionId}`);
  const field = page.locator('[data-slot="composer"] textarea').first();
  await field.waitFor();
  return field;
}

/** The newest user bubble's text, as the transcript shows it. */
const lastUserBubble = (page) =>
  page.locator('[data-pane] [data-slot="message"][data-align="end"] .pk-bubble-content').last();

async function sendAndCheck(page, field, draft) {
  await expect(field).toHaveValue(draft);
  await field.press("Enter");
  await expect(field).toHaveValue("");
  await expect.poll(() => lastUserBubble(page).textContent()).toBe(draft);
  // The reply ends before the next draft, which would otherwise go out as a steer.
  await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
}

test("typed drafts are sent character for character", async ({ page }) => {
  const field = await openSession(page, "composerverbatim");
  for (const lines of DRAFTS) {
    await field.click();
    for (const [i, line] of lines.entries()) {
      if (i > 0) await field.press("Shift+Enter");
      await page.keyboard.type(line);
    }
    await sendAndCheck(page, field, lines.join("\n"));
  }
});

test("a paste inserts only the pasted text and is sent as it stands", async ({ page }) => {
  const field = await openSession(page, "composerpaste");
  await field.click();
  await page.keyboard.type("keep *this* as typed: ");
  await page.evaluate(() => navigator.clipboard.writeText("x \\* y\n3. foo\n5. bar"));
  await field.press("ControlOrMeta+V");
  await sendAndCheck(page, field, "keep *this* as typed: x \\* y\n3. foo\n5. bar");
});

test("an IME composition commits into the draft without sending it", async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== "chromium", "IME composition is driven through the Chrome protocol");
  const field = await openSession(page, "composerime");
  await field.click();
  await page.keyboard.type("**粗体** ");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Input.imeSetComposition", { text: "zhong", selectionStart: 5, selectionEnd: 5 });
  await cdp.send("Input.imeSetComposition", { text: "中文", selectionStart: 2, selectionEnd: 2 });
  await cdp.send("Input.insertText", { text: "中文" });
  await sendAndCheck(page, field, "**粗体** 中文");
});
