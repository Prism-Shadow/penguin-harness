/**
 * Right-click menus on the sidebar's conversations and folders, and their keys.
 *
 * - A menu opens at the pointer with the entries its "…" button has; each key does its entry's work,
 *   and only while the menu is open: Delete asks first, Archive can be taken back.
 * - Archiving says when it was refused, and when the conversation still waits for an approval.
 * - No menu eats what is typed next, nor stays over the page that Back leads to.
 */
import { test, expect, request } from "@playwright/test";
import { mkdir, mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { login, provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
// One user per worker process: a failed test restarts the worker, which seeds again.
const U = `contextmenus${process.pid}`;
const P = "password123";
const REPLIED = "Tides at the harbour";
const QUIET = "Letters to the lighthouse";
/** The conversations' ids by title. */
const ids = {};

test.use({ permissions: ["clipboard-read", "clipboard-write"], locale: "en-US" });

test.beforeAll(async () => {
  test.setTimeout(240_000);
  const ctx = await request.newContext();
  await provisionAndLogin(ctx, U, P);
  const projectId = (await (await ctx.get(`${BASE}/api/projects`)).json()).projects[0].projectId;
  const put = await ctx.put(`${BASE}/api/projects/${projectId}/models`, {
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
  // Real directories: a Workspace is validated by realpath and must exist.
  const root = await mkdtemp(join(tmpdir(), "penguin-menus-"));
  const create = async (workspace, title) => {
    const res = await ctx.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { workspace },
    });
    expect(res.ok(), await res.text()).toBeTruthy();
    const { session } = await res.json();
    if (title !== undefined)
      await ctx.patch(`${BASE}/api/sessions/${session.sessionId}`, { data: { title } });
    return session;
  };
  const harbour = join(root, "harbour");
  await mkdir(harbour);
  ids[QUIET] = (await create(harbour, QUIET)).sessionId;
  const replied = await create(harbour, REPLIED);
  ids[REPLIED] = replied.sessionId;
  const sent = await ctx.post(`${BASE}/api/sessions/${replied.sessionId}/tasks`, {
    data: { input: [{ type: "text", text: "message menu test" }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  await expect
    .poll(async () => {
      const { session } = await (await ctx.get(`${BASE}/api/sessions/${replied.sessionId}`)).json();
      return session.status === "idle" && session.hasTrace;
    })
    .toBe(true);
  await ctx.dispose();
});

// By its tag: an open menu hides the page behind it from the accessibility tree.
const sidebarOf = (page) => page.locator("aside").first();
const chat = (page, title) => sidebarOf(page).locator(`[data-session-id="${ids[title]}"]`);
const folderRow = (page, name) =>
  sidebarOf(page)
    .locator("[data-session-group-head]")
    .getByRole("button", { name, exact: true, includeHidden: true });
const openMenu = (page) => page.locator('[role="menu"][data-open]');

async function openApp(page) {
  await login(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "en" });
  await page.goto(`${BASE}/chat`);
  await expect(chat(page, REPLIED)).toBeVisible({ timeout: 60_000 });
}

/** Right-clicks 60px into a row, once it is at rest, waits for its menu, and says where it clicked. */
async function rightClick(page, row) {
  await row.click({ button: "right", position: { x: 60, y: 12 } });
  await expect(openMenu(page)).toBeVisible();
  const box = await row.boundingBox();
  return { x: box.x + 60, y: box.y + 12 };
}

/** What a menu offers: each entry's words and the key it answers to. */
const entriesOf = async (page) => {
  await expect(openMenu(page).first()).toBeVisible();
  return openMenu(page)
    .getByRole("menuitem")
    .evaluateAll((items) =>
      items.map((item) => {
        const key = item.querySelector('[data-slot="menu-hotkey"]');
        const words = [...item.childNodes].filter((n) => n !== key).map((n) => n.textContent);
        return [words.join(" "), key?.textContent ?? null, item.getAttribute("data-hotkey")];
      }),
    );
};

const CHAT_ENTRIES = [
  ["Open in new tab", "W", "w"],
  ["Pin", "P", "p"],
  ["Rename", "R", "r"],
  ["Remote control", "T", "t"],
  ["Fork", "F", "f"],
  ["Copy ID", "C", "c"],
  ["Archive", "A", "a"],
  ["Delete", process.platform === "darwin" ? "⌫" : "Del", "backspace"],
];

test("a conversation's menu opens at the pointer, and is the same from its button", async ({
  page,
}) => {
  await openApp(page);
  const row = chat(page, REPLIED);
  const at = await rightClick(page, row);
  const box = await openMenu(page).boundingBox();
  expect(Math.abs(box.x - at.x), "opens at the pointer, across").toBeLessThan(8);
  expect(Math.abs(box.y - at.y), "opens at the pointer, down").toBeLessThan(8);
  expect(await entriesOf(page)).toEqual(CHAT_ENTRIES);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);
  await row.hover();
  await row.locator("xpath=ancestor::li").getByRole("button", { name: "More actions" }).click();
  expect(await entriesOf(page)).toEqual(CHAT_ENTRIES);
});

test("each key on a conversation does its entry's work, and only while the menu is open", async ({
  page,
}) => {
  const socket = await watchSocket(page);
  await openApp(page);
  const row = chat(page, QUIET);
  const ask = page.getByRole("alertdialog");
  // With no menu open the letters are only letters.
  await row.focus();
  for (const key of ["p", "r", "a", "Backspace"]) await page.keyboard.press(key);
  await expect(page.locator('[data-slot="dialog-content"]')).toHaveCount(0);
  await expect(ask).toHaveCount(0);
  await expect(row).toBeVisible();

  await rightClick(page, row);
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(ids[QUIET]);
  await rightClick(page, row);
  await page.keyboard.press("r");
  await expect(page.locator('[data-slot="dialog-content"]').getByRole("textbox")).toBeFocused();
  await page.keyboard.press("Escape");

  await rightClick(page, row);
  await page.keyboard.press("Backspace");
  await expect(ask).toContainText(QUIET);
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(row).toBeVisible();

  await rightClick(page, row);
  await page.keyboard.press("a");
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row).toBeVisible();

  socket.answer("PATCH", `/api/sessions/${ids[QUIET]}`, {
    status: 500,
    body: { error: { code: "internal", message: "no" } },
  });
  await rightClick(page, row);
  await page.keyboard.press("a");
  await expect(page.getByText("The server hit an internal error")).toBeVisible();
  await expect(row).toBeVisible();
});

test("archiving a conversation that waits for an approval says that it still does", async ({
  page,
}) => {
  await openApp(page);
  const { session } = await (await page.request.get(`${BASE}/api/sessions/${ids[QUIET]}`)).json();
  const at = `${BASE}/api/projects/${session.projectId}/agents/${session.agentId}/sessions`;
  const made = await page.request.post(at, {
    data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const { sessionId } = (await made.json()).session;
  const url = `${BASE}/api/sessions/${sessionId}`;
  await page.request.post(`${url}/tasks`, {
    data: { input: [{ type: "text", text: "check the directory" }] },
  });
  const row = sidebarOf(page).locator(`[data-session-id="${sessionId}"]`);
  await expect(row.locator('[data-glyph="approvals"]')).toBeVisible({ timeout: 30_000 });
  await rightClick(page, row);
  await page.keyboard.press("a");
  await expect(page.getByText("Archived, still waiting for your approval")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Archived chats: 1 waiting for you", exact: true }),
  ).toBeVisible();
  await page.request.post(`${url}/abort`);
  await page.request.delete(url);
});

test("no menu takes what is typed next, or stays as the page changes", async ({ page }) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[REPLIED]}`);
  // Not the stand-in that takes what is typed while New chat is on its way.
  const message = page.locator('[data-pane] [data-slot="composer"] textarea');
  await message.fill("Compare");
  for (const close of [
    () => page.keyboard.press("c"),
    () => page.keyboard.press("Escape"),
    () => page.mouse.click(900, 200),
  ]) {
    await rightClick(page, chat(page, QUIET));
    await close();
    // With no wait: the menu is still fading out.
    await page.keyboard.type(" it");
  }
  await expect(message).toHaveValue("Compare it it it");

  await rightClick(page, folderRow(page, "harbour"));
  await page.keyboard.press("n");
  await page.keyboard.type("every letter of it", { delay: 20 });
  await expect(page).toHaveURL(/\/chat\/new/);
  await expect(message).toHaveValue("every letter of it");

  await rightClick(page, chat(page, QUIET));
  await page.goBack();
  await expect(page).toHaveURL(new RegExp(ids[REPLIED]));
  await expect(page.locator('[role="menu"]')).toHaveCount(0);
  await expect(message).toHaveValue("Compare it it it");
  await page.keyboard.type("a");
  await expect(chat(page, QUIET)).toBeVisible();
});
