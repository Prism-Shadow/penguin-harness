/**
 * The sidebar's long lists: a group shows its first SIDEBAR_PAGE_SIZE (10) conversations plus a
 * reveal row that counts THIS group's own remainder ("展开其余 25 个对话") and does what it says:
 * one click shows every one of them, fetched past the loaded page, and a "收起" row folds the
 * group back to its first page.
 *
 * Grouped by time, the buckets are stretches of ONE list: the list carries the same single
 * reveal row, counted off the Project's total, with no second "load more" row beside it.
 *
 * A list taller than the viewport must scroll INSIDE the sidebar: the document itself
 * stays unscrollable before and after the reveal. Each row's sr-only Agent name is
 * position:absolute, and without a positioned scroller those boxes anchored to the
 * initial containing block, stretched the document, and let the whole page scroll (the
 * composer could be pushed up, leaving blank space below).
 *
 * Standalone spec: shares one server with the other specs, so it registers its own user
 * (auto-provisions a default Project) and seeds sessions via the API.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "pageuser";
const P = "password123";
const PAGE = 10; // SIDEBAR_PAGE_SIZE
const TOTAL = 35; // more than two pages past the first, so a reveal by pages would show

/** Log in as a fresh user (own default Project), point it at the mock LLM, and seed TOTAL sessions. */
async function seedSessions(page, user) {
  await provisionAndLogin(page.request, user, P);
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

  // Seed the sessions (each gets its own temporary Workspace; the sidebar merges them into
  // the single temporary-workspace group, so one group holds them all).
  for (let i = 0; i < TOTAL; i++) {
    const res = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      { data: {} },
    );
    expect(res.ok(), `create session ${i}: ${await res.text()}`).toBeTruthy();
  }
  return projectId;
}

test("one click shows all of a group, and 收起 folds it back", async ({ page }) => {
  await seedSessions(page, U);

  await page.goto(`${BASE}/chat`);
  const sidebar = page.getByRole("complementary");
  // Untitled rows all read "新对话" (distinct from the nav's "新建对话", which is not matched
  // by substring). One page: exactly 10 rows.
  const rows = sidebar.getByText("新对话");
  await expect(rows).toHaveCount(PAGE);
  // The reveal row names the group's own hidden conversations, counted off its exact
  // server share rather than a shared "there is more somewhere" signal.
  const reveal = sidebar.getByRole("button", { name: `展开其余 ${TOTAL - PAGE} 个对话` });
  await expect(reveal).toBeVisible();
  // Exact: the sidebar's own "收起侧边栏" control would match a substring lookup.
  const collapse = sidebar.getByRole("button", { name: "收起", exact: true });
  await expect(collapse).toHaveCount(0);

  // The 10-row list plus the group chrome already exceeds the 720px viewport: it must
  // scroll inside the sidebar, never stretch the document (the sr-only regression up top).
  const docScrollable = () =>
    page.evaluate(
      () => document.documentElement.scrollHeight > document.documentElement.clientHeight + 1,
    );
  expect(await docScrollable(), "document scrollable before the reveal").toBe(false);

  // One click: every row the label counted, no reveal row left, and 收起 now offered.
  await reveal.click();
  await expect(rows).toHaveCount(TOTAL);
  await expect(sidebar.getByRole("button", { name: /展开其余/ })).toHaveCount(0);
  await expect(collapse).toBeVisible();

  // Still only the sidebar scrolls after the list grew past one page.
  expect(await docScrollable(), "document scrollable after the reveal").toBe(false);

  // 收起 returns the group to its first page, and the reveal row names the remainder again.
  await collapse.click();
  await expect(rows).toHaveCount(PAGE);
  await expect(reveal).toBeVisible();
  await expect(collapse).toHaveCount(0);
});

test("grouped by time, the whole list has one reveal row, and one click shows the rest", async ({
  page,
}) => {
  await seedSessions(page, "pagetimeuser");
  await page.addInitScript(() => localStorage.setItem("penguin.sidebarGroupMode", "time"));

  await page.goto(`${BASE}/chat`);
  const sidebar = page.getByRole("complementary");
  const rows = sidebar.getByText("新对话");
  /** Every row that reveals more of the list, whatever it says: there must only ever be one. */
  const revealRows = sidebar.getByRole("button", { name: /展开其余|加载更多/ });
  await expect(rows).toHaveCount(PAGE);
  await expect(revealRows).toHaveCount(1);
  await expect(revealRows).toHaveText(`展开其余 ${TOTAL - PAGE} 个对话`);

  await revealRows.click();
  await expect(rows).toHaveCount(TOTAL);
  await expect(revealRows).toHaveCount(0);

  await sidebar.getByRole("button", { name: "收起", exact: true }).click();
  await expect(rows).toHaveCount(PAGE);
  await expect(revealRows).toHaveCount(1);
});

test("a search finds a conversation no page has loaded", async ({ page }) => {
  const projectId = await seedSessions(page, "pagesearchuser");
  const list = await (
    await page.request.get(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions?limit=100&order=activity`,
    )
  ).json();
  // The least recently active one: far below the sidebar's first page.
  const buried = list.sessions.at(-1);
  const renamed = await page.request.patch(`${BASE}/api/sessions/${buried.sessionId}`, {
    data: { title: "Harbour lights" },
  });
  expect(renamed.ok(), await renamed.text()).toBeTruthy();

  await page.goto(`${BASE}/chat`);
  const sidebar = page.getByRole("complementary");
  const rows = sidebar.locator('[data-testid="session-row"]');
  await expect(rows).toHaveCount(PAGE);
  await expect(sidebar.getByText("Harbour lights")).toHaveCount(0);

  await sidebar.getByRole("button", { name: "列表选项" }).click();
  await page.getByRole("menuitem", { name: "搜索对话" }).click();
  await sidebar.getByRole("searchbox", { name: "搜索对话" }).fill("harbour");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Harbour lights");

  await sidebar.getByRole("searchbox", { name: "搜索对话" }).fill("no such words");
  await expect(rows).toHaveCount(0);
  await expect(sidebar.getByText("没有匹配的对话")).toBeVisible();
});
