/**
 * Every Workspace that holds conversations is a sidebar group — not only the ones an
 * Agent's first page happened to touch.
 *
 * The list is fetched per Agent, ten newest conversations first, so with dozens of
 * Workspaces most of them have no loaded row. The group list therefore comes from the
 * server's per-Workspace counts (with each Workspace's newest-Session stamp for ordering),
 * all of it in one scrolling list, and the groups the first page never touched fetch their own
 * rows together, in one request.
 *
 * Fifteen Workspaces on ONE Agent, three conversations each, seeded oldest Workspace
 * first: the Agent's ten newest rows reach four Workspaces, so eleven groups exist only
 * through the counts.
 *
 * Standalone spec: shares one server with the other specs, so it registers its own user
 * (auto-provisions a default Project) and seeds sessions via the API.
 */
import { test, expect } from "@playwright/test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "wscompleteuser";
const P = "password123";
const WORKSPACES = 15;
const PER_WORKSPACE = 3;

/** One group's block in the sidebar (the kit's sidebar group), located by its folder row's label. */
const groupBlock = (sidebar, label) =>
  sidebar
    .locator('[data-sidebar="group"]')
    .filter({ has: sidebar.page().locator("[data-session-group-head]", { hasText: label }) });

/** Conversation rows inside one group's block, located by the group's label. */
const groupRows = (sidebar, label) =>
  groupBlock(sidebar, label).locator('[data-testid="session-row"]');

const name = (i) => `ws-${String(i).padStart(2, "0")}`;

test("every Workspace with conversations is a group in one list, by recency", async ({ page }) => {
  // Real directories: a Workspace is validated by realpath and must exist.
  const root = await mkdtemp(join(tmpdir(), "penguin-wsall-"));
  const dirs = [];
  for (let i = 1; i <= WORKSPACES; i++) {
    const dir = join(root, name(i));
    await mkdir(dir);
    dirs.push(dir);
  }

  await provisionAndLogin(page.request, U, P);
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

  // Oldest Workspace first, so the newest ten rows of the Agent's whole stream belong to
  // ws-15, ws-14, ws-13 and one row of ws-12: the other eleven Workspaces are known to the
  // sidebar through the counts alone.
  for (const dir of dirs) {
    for (let i = 0; i < PER_WORKSPACE; i++) {
      const res = await page.request.post(
        `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
        { data: { workspace: dir } },
      );
      expect(res.ok(), `create in ${dir}: ${await res.text()}`).toBeTruthy();
    }
  }

  /** The page requests of every batch that asks for groups' own first pages, on the socket or over HTTP. */
  const groupAsks = [];
  const asked = (path, body) => {
    if (
      path.endsWith("/sessions/batch") &&
      body.requests.some((r) => r.workspaceGroup !== undefined)
    )
      groupAsks.push(body.requests);
  };
  (await watchSocket(page)).onCall((call) => asked(call.path, call.body));
  page.on("request", (request) => {
    if (request.method() === "POST") asked(request.url(), request.postDataJSON());
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${BASE}/chat`);
  const sidebar = page.getByRole("complementary");

  // All fifteen, newest first, each with its own rows, though the Agent's first page touched four.
  const heads = sidebar.locator("[data-session-group-head]");
  await expect(heads).toHaveCount(WORKSPACES);
  await expect(heads).toContainText(
    Array.from({ length: WORKSPACES }, (_, i) => name(WORKSPACES - i)),
  );
  for (let i = 1; i <= WORKSPACES; i++)
    await expect(groupRows(sidebar, name(i)), name(i)).toHaveCount(PER_WORKSPACE);
  expect(groupAsks, "the groups ask for their first pages together").toHaveLength(1);

  // Nothing is left to reveal in a group whose whole share is on screen, and no pager.
  await expect(sidebar.getByRole("button", { name: /展开其余|下一页/ })).toHaveCount(0);

  // Scrolling reaches the last of them.
  await groupRows(sidebar, name(1)).last().scrollIntoViewIfNeeded();
  await expect(groupRows(sidebar, name(1)).last()).toBeInViewport();
});
