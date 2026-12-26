/**
 * Opening or closing a popup renders the popup and its button, not the page they stand in. Where the
 * open state is held high up, as state of the chat page or of the sidebar, everything below renders
 * at each press: hundreds of components, in the frame that should show the popup.
 *
 * React calls a hook for its developer tools at the end of each commit, in the shipped build too.
 * It says which components rendered; those outside a popup are counted, commit by commit.
 *
 * A failure names the parts of the page that rendered most. Keep the open state in the popup
 * itself; where something else has to know it, use a `Flag` (library/session/src/web/chat/flag-store.ts).
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** The button with its icon, its hint and its sidebar or toolbar box: 10 to 60 of them. */
const LIMIT = 100;

const countRenders = () => {
  const COMPONENTS = new Set([0, 1, 11, 14, 15]);
  window.renders = [];
  const elementOf = (fiber) => {
    for (let at = fiber; at; at = at.child)
      if (at.stateNode instanceof Element) return at.stateNode;
    for (let at = fiber; at; at = at.return)
      if (at.stateNode instanceof Element) return at.stateNode;
    return null;
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    renderers: new Map(),
    supportsFiber: true,
    inject: () => 1,
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_, root) {
      const parts = {};
      const walk = (first) => {
        for (let fiber = first; fiber; fiber = fiber.sibling) {
          const was = fiber.alternate;
          if (was === null) continue;
          const rendered =
            COMPONENTS.has(fiber.tag) &&
            fiber.flags & 1 &&
            (fiber.memoizedProps !== was.memoizedProps ||
              fiber.memoizedState !== was.memoizedState ||
              fiber.child !== was.child);
          const el = rendered && elementOf(fiber);
          if (el && !el.closest("[data-base-ui-portal]")) {
            const part = el.closest("[data-slot]")?.dataset.slot ?? el.localName;
            parts[part] = (parts[part] ?? 0) + 1;
          }
          if (fiber.child !== was.child) walk(fiber.child);
        }
      };
      walk(root.current.child);
      window.renders.push(parts);
    },
  };
};

/** The commit with the most components of the page: how many, and where. */
async function dearest(page, act, done) {
  await page.evaluate(() => (window.renders = []));
  await act();
  await done();
  const commits = await page.evaluate(() => window.renders);
  expect(commits.length, "React told of its commits").toBeGreaterThan(0);
  return commits
    .map((parts) => ({ count: Object.values(parts).reduce((sum, n) => sum + n, 0), parts }))
    .sort((a, b) => b.count - a.count)[0];
}

test("the session details and the list's options open without the page around them", async ({
  page,
}) => {
  await provisionAndLogin(page.request, `alone${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const { sessionId } = (await made.json()).session;
  const sent = await page.request.post(`${BASE}/api/sessions/${sessionId}/tasks`, {
    data: { input: [{ type: "text", text: "Some words to read here" }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();

  await page.addInitScript(countRenders);
  await page.goto(`${BASE}/chat/${sessionId}`);
  const details = page.getByRole("button", { name: "会话信息" });
  const options = page.getByRole("button", { name: "列表选项" });
  await expect(details).toBeVisible();
  await expect(options).toBeVisible();
  // The reply and the first reads are over.
  await page.waitForTimeout(2500);

  for (const [name, button, popup] of [
    ["session details", details, page.locator('[data-slot="popover-content"]')],
    ["list options", options, page.getByRole("menu")],
  ]) {
    await button.hover();
    await page.waitForTimeout(700);
    const opening = await dearest(
      page,
      () => button.click(),
      () => expect(popup).toBeVisible(),
    );
    expect(opening.count, `${name} opens: ${JSON.stringify(opening.parts)}`).toBeLessThan(LIMIT);
    const closing = await dearest(
      page,
      () => page.keyboard.press("Escape"),
      () => expect(popup).toBeHidden(),
    );
    expect(closing.count, `${name} closes: ${JSON.stringify(closing.parts)}`).toBeLessThan(LIMIT);
  }
});
