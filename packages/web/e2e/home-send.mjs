/** The home page's composer and a Project to send from, for the specs of the first message. */
import { expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";

export const composer = (page) => page.locator('[data-pane] [data-slot="composer"] textarea');
export const send = (page) => page.locator("[data-pane] .pk-prompt-input-submit");
export const sentMessages = (page) =>
  page.locator('[data-pane] [data-slot="message"][data-align="end"] .pk-bubble-content');

const model = (modelId) => ({
  provider: "custom",
  modelId,
  apiKey: "sk-mock",
  baseUrl: MOCK,
  contextWindow: 200000,
});

/**
 * Signs in a new person whose Project has two mock models; returns the Project's API address. New
 * on every run: drafts follow the account, so an earlier run's text would be in the box.
 */
export async function mockProject(page, name) {
  await provisionAndLogin(page.request, `${name}${Date.now().toString(36)}`, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects.projects[0].projectId}`;
  const models = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [model("claude-4-8"), model("claude-4-9")],
    },
  });
  expect(models.ok(), "put models").toBeTruthy();
  return project;
}
