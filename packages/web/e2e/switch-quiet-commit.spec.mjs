/**
 * While React puts a conversation on screen, nothing asks for another render at once. If something
 * does, from a layout effect, its cleanup or a ref, React runs the late effects and that render in
 * the same frame, and the switch has one long frame instead of two short ones.
 *
 * React calls a hook for its developer tools at the end of each commit, in the shipped build too.
 * By then the layout effects have run, and the root knows whether a synchronous render is asked
 * for. The commit that is read is the one that changes which page is on screen.
 *
 * - From one conversation to another by a click in the list: the first visit, back, and there again.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
const TITLES = ["Harbour notes", "Meadow notes"];

async function setUp(page) {
  await provisionAndLogin(page.request, `quiet${process.pid}`, "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const ids = [];
  for (const title of TITLES) {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...MODEL, approvalMode: "allow-all" },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    const id = (await made.json()).session.sessionId;
    const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
      data: { input: [{ type: "text", text: `${title}, some words to read here` }] },
    });
    expect(sent.ok(), await sent.text()).toBeTruthy();
    await page.request.patch(`${BASE}/api/sessions/${id}`, { data: { title } });
    ids.push(id);
  }
  return ids;
}

/** Writes down each commit that changes the page on screen, and who asked for a render in it. */
const watchCommits = () => {
  const SYNC = 2;
  const typeOf = ({ type }) => type?.render ?? type?.type ?? type;
  const askers = (first, found = []) => {
    for (let fiber = first; fiber; fiber = fiber.sibling) {
      if (fiber.lanes & SYNC) found.push(String(typeOf(fiber)).slice(0, 160));
      if (fiber.childLanes & SYNC) askers(fiber.child, found);
    }
    return found;
  };
  let on;
  window.__arrivals = [];
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    inject: () => 1,
    checkDCE() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_, root) {
      const pane = document.querySelector("[data-workspace-page][data-pane]");
      const now = pane?.dataset.workspacePage;
      if (now === on) return;
      on = now;
      const asked = (root.pendingLanes & SYNC) !== 0;
      window.__arrivals.push({ page: now, asked, by: asked ? askers(root.current.child) : [] });
    },
  };
};

test("nothing asks for a render while a conversation is put on screen", async ({ page }) => {
  const [one, two] = await setUp(page);
  await page.addInitScript(watchCommits);
  await page.goto(`${BASE}/chat/${one}`);
  const shown = (id) => page.locator(`[data-workspace-page$="${id}"][data-pane]`);
  await expect(shown(one).getByText(`${TITLES[0]}, some words`).first()).toBeVisible();
  for (const id of [two, one, two]) {
    await page.evaluate(() => (window.__arrivals = []));
    await page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first().click();
    await expect(shown(id).getByText("some words to read here").first()).toBeVisible();
    const arrivals = await page.evaluate(() => window.__arrivals);
    expect(arrivals).toEqual([{ page: `chat:${id}`, asked: false, by: [] }]);
  }
});
