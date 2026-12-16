import { expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

/** Give each Files scenario a Project with a usable default model before creating its Sessions. */
export async function filesProject(request, user) {
  await provisionAndLogin(request, user, "password123");
  const { projects } = await (await request.get("/api/projects")).json();
  const project = `/api/projects/${projects[0].projectId}`;
  const model = { provider: "custom", modelId: "claude-4-8" };
  await expect(
    await request.put(`${project}/models`, {
      data: {
        defaultModel: model,
        models: [
          { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
        ],
      },
    }),
  ).toBeOK();

  return async (workspace) => {
    const created = await request.post(`${project}/agents/default_agent/sessions`, {
      data: { workspace },
    });
    await expect(created).toBeOK();
    return (await created.json()).session.sessionId;
  };
}
