/**
 * A list the page cannot do without could not be read: the Projects, a Project's Agents, its
 * conversations.
 *
 * - The page and the sidebar say it with Retry, nothing is grey for good, and the page asked for opens
 *   without a press once the server answers.
 * - An unknown list of Agents is never, in any frame, called empty.
 * - Given every call about conversations fails, then the opened one says that its messages couldn't be
 *   read; both go without a press.
 * - Given messages came while the others couldn't be read, then each is there once, in order.
 */
import { test, expect } from "@playwright/test";
import { watchSocket } from "./api-socket.mjs";
import { shellPages } from "./shell-pages.mjs";

const HISTORY = /\/sessions\/[^/]+\/history(\?|$)/;
const REFUSED = { status: 500, body: { error: { code: "internal", message: "out of order" } } };
const PROJECTS = "/api/projects";
const AGENTS = /^\/api\/projects\/[^/]+\/agents(\?.*)?$/;
const CHATS = /\/sessions(\/|\?|$)/;
/** The longest wait between two reads in the first half minute, and some. */
const BY_ITSELF = { timeout: 25_000 };

test.setTimeout(120_000);

/** One of everything, and the socket whose calls the case refuses. */
async function start(page, user) {
  await page.setViewportSize({ width: 1440, height: 900 });
  const pages = await shellPages(page, user, "password123");
  const socket = await watchSocket(page);
  return { socket, path: (name) => pages.find((one) => one.name === name).path };
}

const sidebar = (page) => page.locator("[data-session-list]");
const grey = (page) =>
  page
    .locator('[data-slot="skeleton"], [data-slot="sidebar-menu-skeleton"]')
    .filter({ visible: true });
const inPage = (page, of) => page.locator(`main [data-list-failed="${of}"]`);
const inSidebar = (page, of) => sidebar(page).locator(`[data-list-failed="${of}"]`);
const retryIn = (place) => place.getByRole("button", { name: "重试" });

/** Notes from now on, frame by frame, whether any of `texts` was ever on screen. */
async function watchFor(page, texts) {
  await page.addInitScript((texts) => {
    window.said = [];
    const look = () => {
      const now = document.body?.innerText ?? "";
      for (const text of texts)
        if (now.includes(text) && !window.said.includes(text)) window.said.push(text);
      requestAnimationFrame(look);
    };
    look();
  }, texts);
  return () => page.evaluate(() => window.said);
}

test("without the list of Projects the page says so, and opens when the server answers", async ({
  page,
}) => {
  const { socket } = await start(page, "lists_projects");
  const said = await watchFor(page, ["还没有 Project", "还没有对话", "找不到"]);
  const works = socket.answer("GET", PROJECTS, REFUSED);
  await page.goto("/agents/default_agent?tab=tools");
  await expect(inPage(page, "projects")).toContainText("无法加载 Project 列表");
  await expect(inSidebar(page, "projects")).toContainText("无法加载 Project 列表");
  await expect(grey(page)).toHaveCount(0);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(retryIn(inPage(page, "projects"))).toBeInViewport();
  await page.setViewportSize({ width: 1440, height: 900 });
  // Settings know no Project.
  await page.goto("/settings/appearance");
  await expect(page.getByRole("heading", { name: "外观" }).first()).toBeVisible();
  await expect(inPage(page, "projects")).toHaveCount(0);

  await page.goto("/agents/default_agent?tab=tools");
  await expect(inPage(page, "projects")).toBeVisible();
  expect(await said()).toEqual([]);
  works();
  await expect(page.getByRole("heading", { level: 1, name: "工具" })).toBeVisible(BY_ITSELF);
  await expect(page.locator("[data-list-failed]")).toHaveCount(0);
  await expect(sidebar(page).getByText("Billing exporter")).toBeVisible();
  expect(new URL(page.url()).pathname + new URL(page.url()).search).toBe(
    "/agents/default_agent?tab=tools",
  );
});

test("an unknown list of Agents is never an empty one", async ({ page }) => {
  const { socket } = await start(page, "lists_agents");
  const said = await watchFor(page, ["还没有对话", "（无）"]);
  const works = socket.answer("GET", AGENTS, REFUSED);
  await page.goto("/chat/new");
  await expect(inSidebar(page, "agents")).toContainText("无法加载 Agent 列表");
  await expect(grey(page)).toHaveCount(0);
  await expect(page.getByText("加载中")).toHaveCount(0);
  expect(await said()).toEqual([]);
  // The address that opens the last conversation: which one that is isn't known.
  await page.goto("/chat");
  await expect(inPage(page, "agents")).toContainText("无法加载 Agent 列表");
  await expect(grey(page)).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe("/chat");
  await page.goto("/agents");
  await expect(inPage(page, "agents")).toContainText("无法加载 Agent 列表");
  expect(await said()).toEqual([]);
  works();
  await expect(sidebar(page).getByText("Billing exporter")).toBeVisible(BY_ITSELF);
  await expect(page.locator("[data-list-failed]")).toHaveCount(0);
  await expect(page.locator("main").getByText("General Agent").first()).toBeVisible();
  expect(await said()).toEqual([]);
});

test("a conversation nobody answers for says so, and opens when the server answers", async ({
  page,
}) => {
  const { socket, path } = await start(page, "lists_chats");
  const said = await watchFor(page, ["还没有对话", "找不到"]);
  const ends = ["GET", "POST"].map((method) => socket.answer(method, CHATS, REFUSED));
  await page.goto(path("conversation"));
  const failed = page.locator("main").getByText("历史消息加载失败");
  await expect(failed).toBeVisible();
  await expect(retryIn(page.locator("main")).first()).toBeVisible();
  await expect(inSidebar(page, "chats")).toContainText("无法加载对话列表");
  await expect(grey(page)).toHaveCount(0);
  expect(await said()).toEqual([]);
  for (const end of ends) end();
  await expect(failed).toHaveCount(0, BY_ITSELF);
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  await expect(sidebar(page).getByText("Weekly notes")).toBeVisible(BY_ITSELF);
  await expect(page.locator("[data-list-failed]")).toHaveCount(0);
  expect(new URL(page.url()).pathname).toBe(path("conversation"));
});

/** Long messages sent to a conversation from another window, and the marks of those on screen. */
function fromElsewhere(page, chat) {
  const api = chat.replace("/chat/", "/api/sessions/");
  // Sent from another window, and so long that the page reads the newest of them alone at first.
  const send = async (name) => {
    const text = `find marker test, ${name} ${"tide ".repeat(9_000)}`;
    const sent = await page.request.post(`${api}/tasks`, {
      data: { input: [{ type: "text", text }] },
    });
    expect(sent.ok(), await sent.text()).toBe(true);
    const status = async () => (await (await page.request.get(api)).json()).session.status;
    await expect.poll(status).toBe("idle");
  };
  const transcript = page.getByRole("region", { name: "对话", exact: true });
  const said = async () =>
    (await transcript.textContent()).match(/find marker test, \w+|A second paragraph also/g);
  const asked = (...names) =>
    names.flatMap((name) => [`find marker test, ${name}`, "A second paragraph also"]);
  return { send, said, asked };
}

test("messages that came while the others couldn't be read are there once", async ({ page }) => {
  const { socket, path } = await start(page, "lists_meanwhile");
  const { send, said, asked } = fromElsewhere(page, path("conversation"));
  await send("one");
  await page.goto(path("conversation"));
  await expect.poll(said).toEqual(asked("one"));

  const works = socket.answer("GET", HISTORY, REFUSED);
  const output = socket.calls.find((call) => /\/sessions\/[^/]+\/stream$/.test(call.path)).path;
  socket.emit(output, "server_event", { type: "resync_required" });
  const line = page.locator("[data-history-unread]");
  await expect(line).toContainText("无法加载最新消息");
  await send("two");
  await send("three");
  works();
  await retryIn(line).click();
  await expect(line).toHaveCount(0);
  await expect.poll(said).toEqual(asked("one", "two", "three"));
});
