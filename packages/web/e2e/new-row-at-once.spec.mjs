/**
 * A conversation started elsewhere is in the sidebar with the notice of its creation.
 *
 * - Its row comes without the list being asked for, in its folder, first in it, in a folder longer
 *   than the page that was read and in one the list did not have.
 * - The row that shows a folder's rest counts it; what the list says then is what it says after the
 *   page is loaded again.
 * - An open search shows it only if it fits.
 * - Under the pointer the list stands still, and the row comes when the pointer has left.
 */
import { test, expect } from "@playwright/test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** How many of a folder's conversations show before it is opened whole. */
const FIRST_PAGE = 10;

/** A list with a folder of `FIRST_PAGE + 2` conversations, the page's messages counted. */
async function open(page) {
  await provisionAndLogin(page.request, `newrow${process.pid}${Date.now()}`, "password123");
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [{ ...MODEL, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 1_000_000 }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const root = await mkdtemp(join(tmpdir(), "penguin-new-row-"));
  const folder = async (name) => {
    await mkdir(join(root, name));
    return join(root, name);
  };
  const create = async (workspace) => {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: { ...MODEL, workspace, approvalMode: "allow-all" },
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    return (await made.json()).session.sessionId;
  };
  const long = await folder("long");
  for (let i = 0; i < FIRST_PAGE + 2; i += 1) await create(long);

  const asked = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      if (String(payload).includes("/sessions/batch")) asked.push(String(payload).slice(0, 120));
    }),
  );
  page.on("request", (sent) => {
    if (sent.url().includes("/sessions/batch")) asked.push(sent.url());
  });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${BASE}/chat`);
  const list = page.locator("[data-session-list]");
  const rows = list.locator("[data-session-id]");
  await expect(rows).toHaveCount(FIRST_PAGE);
  await page.mouse.move(900, 300);
  await page.waitForTimeout(1500);
  expect(asked.length, "the test sees the list being asked for").toBeGreaterThan(0);
  asked.length = 0;
  const ids = () => rows.evaluateAll((all) => all.map((row) => row.dataset.sessionId));
  /** The folders' names and the rows that show a rest, in order. */
  const said = async () =>
    (await list.innerText())
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => /^(long|another)$|\d/.test(line));
  return { asked, create, folder, ids, list, long, rows, said };
}

test("a conversation started elsewhere comes with its notice, counted right", async ({ page }) => {
  const { asked, create, folder, ids, list, long, said } = await open(page);
  const more = list.getByRole("button", { name: /\b2\b/ });
  await expect(more).toHaveCount(1);
  const first = await create(long);
  await expect.poll(async () => (await ids())[0]).toBe(first);
  const second = await create(await folder("another"));
  await expect.poll(ids).toContain(second);
  await page.waitForTimeout(800);
  expect(asked, "the list was asked for").toEqual([]);
  const [now, held] = [await said(), await ids()];

  await page.reload();
  await expect.poll(ids).toContain(second);
  await page.waitForTimeout(800);
  const read = await said();
  expect(now.length, "a folder's rest is counted").toBeGreaterThan(2);
  expect([...now].sort()).toEqual([...read].sort());
  expect(held).toEqual(expect.arrayContaining(await ids()));
});

test("an open search shows only what fits", async ({ page }) => {
  const { create, list, long, rows } = await open(page);
  await page.getByRole("complementary").getByRole("button", { name: "List options" }).click();
  await page.getByRole("menuitem", { name: /search/i }).click();
  await page.getByRole("complementary").getByRole("searchbox").fill("nothing is called this");
  await expect(rows).toHaveCount(0);
  await create(long);
  await page.waitForTimeout(1200);
  await expect(rows).toHaveCount(0);
  await expect(list).toBeAttached();
});

test("under the pointer the list stands still for it", async ({ page }) => {
  const { asked, create, ids, long, rows } = await open(page);
  await rows.nth(4).hover();
  const before = await ids();
  const started = await create(long);
  await page.waitForTimeout(1200);
  expect(await ids()).toEqual(before);
  await page.mouse.move(900, 300);
  await expect.poll(ids).toContain(started);
  expect(asked, "the list was asked for").toEqual([]);
});
