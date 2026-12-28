/**
 * A Project of its own for one journey spec, on the mock model: the suite shares one data root,
 * and a journey builds apps and changes Agents. `remove` deletes it with everything the journey
 * made. `imageModel` adds a scripted image model and has the multimodal tools draw with it.
 */
import { expect, test } from "@playwright/test";

const BASE = process.env.BASE_URL;

export async function openProject(page, id, { imageModel } = {}) {
  // --repeat-each reruns a spec on the same data root.
  const index = test.info().repeatEachIndex;
  const projectId = index === 0 ? id : `${id}${index}`;
  const created = await page.request.post(`${BASE}/api/projects`, {
    data: { projectId, name: "Journey" },
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const model = { provider: "custom", modelId: "claude-4-8" };
  const models = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: model,
      models: [
        { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
        ...(imageModel === undefined
          ? []
          : [
              {
                ...imageModel,
                apiKey: "sk-mock",
                baseUrl: `${process.env.MOCK_URL}/v1`,
                clientType: "openai-image",
              },
            ]),
      ],
      ...(imageModel === undefined ? {} : { toolModels: { t2i: imageModel } }),
    },
  });
  expect(models.ok(), await models.text()).toBeTruthy();
  await page.addInitScript((chosen) => {
    localStorage.setItem("penguin.lastProjectId", chosen);
  }, projectId);
  return {
    projectId,
    async remove() {
      await page.request.delete(`${BASE}/api/projects/${projectId}`);
    },
  };
}
