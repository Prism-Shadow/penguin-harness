/**
 * The right-click menus and their keys in a real browser: what each does to somebody's data.
 *
 * Seeded: two folders of two conversations each, one of them with a finished reply that holds
 * words, a web link, a file and a code block.
 *
 * - A conversation's menu is the same from a right-click and from its "…", and each key does its
 *   entry's work, only while the menu is open. Deleting asks; an archive can be taken back.
 * - Archiving moves nobody who has opened another conversation by then; a refused one says so.
 * - A conversation archived while it waits for an approval says so there, and is counted.
 * - A folder's menu, from its row and from its button.
 * - No menu eats what is typed next, nor stays over the page that Back leads to: what is typed at
 *   once after New chat is in the new chat, and the conversation that was left keeps its draft.
 * - In a conversation the menu is about the thing under the pointer.
 * - A terminal, its tab and the files of the Files panel; what ends or deletes something asks.
 */
import { test, expect, request } from "@playwright/test";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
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
/** The folder the two titled conversations are in, set as the data is made. */
let folderPath = "";
/** The conversations' ids by title. */
const ids = {};

test.use({
  permissions: ["clipboard-read", "clipboard-write"],
  locale: "en-US",
});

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
      await ctx.patch(`${BASE}/api/sessions/${session.sessionId}`, {
        data: { title },
      });
    return session;
  };
  const other = join(root, "other");
  const harbour = join(root, "harbour");
  await mkdir(other);
  await mkdir(harbour);
  await writeFile(join(harbour, "plan.md"), "# Plan\n");
  await create(other);
  await create(other);
  ids[QUIET] = (await create(harbour, QUIET)).sessionId;
  const replied = await create(harbour, REPLIED);
  ids[REPLIED] = replied.sessionId;
  folderPath = replied.workspace;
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
const entry = (page, name) => openMenu(page).getByRole("menuitem", { name });

async function openApp(page, prefs = {}) {
  await login(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "en", ...prefs });
  await page.goto(`${BASE}/chat`);
  await expect(chat(page, REPLIED)).toBeVisible({ timeout: 60_000 });
}

/** Right-clicks 60px into a row, once it is at rest, and waits for its menu. */
async function rightClick(page, row) {
  await row.click({ button: "right", position: { x: 60, y: 12 } });
  await expect(openMenu(page)).toBeVisible();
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

test("a conversation's menu is the same from its row and from its button", async ({ page }) => {
  await openApp(page);
  const row = chat(page, REPLIED);
  await rightClick(page, row);
  expect(await entriesOf(page)).toEqual(CHAT_ENTRIES);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);

  const more = row.locator("xpath=ancestor::li").getByRole("button", { name: "More actions" });
  await row.hover();
  await more.click();
  expect(await entriesOf(page), "from the button").toEqual(CHAT_ENTRIES);
});

test("each key on a conversation does its entry's work, and only while the menu is open", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await openApp(page);
  const row = () => chat(page, QUIET);
  const first = sidebarOf(page).locator('[data-testid="session-row"]').first();
  const dialog = page.locator('[data-slot="dialog-content"]');

  // With no menu open the letters are only letters.
  await row().focus();
  for (const key of ["p", "r", "a", "Backspace"]) await page.keyboard.press(key);
  await expect(dialog).toHaveCount(0);
  await expect(row()).toBeVisible();

  await rightClick(page, row());
  await page.keyboard.press("p");
  await expect(first).toContainText(QUIET);
  await rightClick(page, row());
  await expect(entry(page, "Unpin")).toBeVisible();
  await page.keyboard.press("p");
  await expect(first).not.toContainText(QUIET);

  await rightClick(page, row());
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(ids[QUIET]);

  // An input method swallows the letter: the press says "Process" and the key's place.
  await rightClick(page, row());
  await page.evaluate(() =>
    document.activeElement.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Process",
        code: "KeyR",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );
  await expect(dialog).toBeVisible();
  await expect(openMenu(page)).toHaveCount(0);
  const name = dialog.getByRole("textbox");
  await expect(name).toBeFocused();
  expect(await name.evaluate((el) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe(
    QUIET,
  );
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);

  await rightClick(page, row());
  await page.keyboard.press("ControlOrMeta+k");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(openMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");

  // Deleting asks first; Escape keeps the conversation.
  await rightClick(page, row());
  await page.keyboard.press("Backspace");
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText(QUIET);
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);
  await expect(row()).toBeVisible();

  // Archiving does not ask; its line takes it back, and so does ⌘Z. From the keyboard, the focus
  // is on the next row by then.
  await rightClick(page, row());
  await page.keyboard.press("a");
  await expect(row()).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(row()).toBeVisible();
  await row().focus();
  await page.keyboard.press("Shift+F10");
  await expect(openMenu(page).getByRole("menuitem").first()).toBeFocused();
  await page.keyboard.press("a");
  await expect(row()).toHaveCount(0);
  expect(
    await page.evaluate(() => document.activeElement.getAttribute("data-sidebar")),
    "the focus is on a row",
  ).toBe("menu-button");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(row()).toBeVisible();

  const opened = page.waitForEvent("popup");
  await rightClick(page, row());
  await page.keyboard.press("w");
  expect((await opened).url()).toContain(`/chat/${ids[QUIET]}`);
});

test("archiving moves nobody who has gone elsewhere, and says when it was refused", async ({
  page,
}) => {
  const socket = await watchSocket(page);
  await openApp(page);
  const at = (title) => new RegExp(`/chat/${ids[title]}`);
  const message = page.getByRole("textbox", { name: "Message" });
  await chat(page, QUIET).click();
  await expect(page).toHaveURL(at(QUIET));

  // Held until another conversation is open.
  let release;
  const held = new Promise((resolve) => (release = resolve));
  socket.slowDown((call) => (call.method === "PATCH" ? held.then(() => 0) : 0));
  await rightClick(page, chat(page, QUIET));
  await page.keyboard.press("a");
  await chat(page, REPLIED).click();
  await expect(page).toHaveURL(at(REPLIED));
  release();
  await expect(chat(page, QUIET)).toHaveCount(0);
  await expect(page).toHaveURL(at(REPLIED));

  // What was just deleted from the box comes back first; then, elsewhere, the conversation.
  await message.fill("Low tide");
  await message.press("ControlOrMeta+a");
  await message.press("Backspace");
  await message.press("ControlOrMeta+z");
  await expect(message).toHaveValue("Low tide");
  await expect(chat(page, QUIET)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(chat(page, QUIET)).toBeVisible();
  await expect(page).toHaveURL(at(REPLIED));
  await message.fill("");

  socket.answer("PATCH", `/api/sessions/${ids[QUIET]}`, {
    status: 500,
    body: { error: { code: "internal", message: "no" } },
  });
  await rightClick(page, chat(page, QUIET));
  await page.keyboard.press("a");
  await expect(page.getByText("The server hit an internal error")).toBeVisible();
  await expect(chat(page, QUIET)).toBeVisible();
});

test("a folder's menu, from the row and from its button", async ({ page }) => {
  await openApp(page);
  const row = folderRow(page, "harbour");
  await rightClick(page, row);
  const entries = await entriesOf(page);
  expect(entries.map(([words, , key]) => [words, key])).toEqual([
    ["New chat", "n"],
    ["Browse files", "b"],
    ["Pin", "p"],
    ["Rename", "r"],
    ["Copy path", "c"],
    ["Delete workspace", "backspace"],
  ]);
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(folderPath);
  await expect(row).toHaveAttribute("aria-expanded", "true");

  await row.hover();
  await row
    .locator("xpath=ancestor::li")
    .getByRole("button", { name: "Workspace options" })
    .click();
  expect(await entriesOf(page)).toEqual(entries);
  await page.keyboard.press("Backspace");
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("harbour");
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);

  await rightClick(page, row);
  await page.keyboard.press("n");
  await expect(page).toHaveURL(/\/chat\/new$/);
});

test("archiving a conversation that waits for an approval says that it still does", async ({
  page,
}) => {
  await openApp(page);
  const { session } = await (await page.request.get(`${BASE}/api/sessions/${ids[QUIET]}`)).json();
  const at = `${BASE}/api/projects/${session.projectId}/agents/${session.agentId}/sessions`;
  const workspace = join(folderPath, "..", "slips");
  await mkdir(workspace, { recursive: true });
  const made = await page.request.post(at, {
    data: {
      workspace,
      provider: "custom",
      modelId: "claude-4-8",
      approvalMode: "always-ask",
    },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const { sessionId } = (await made.json()).session;
  const url = `${BASE}/api/sessions/${sessionId}`;
  await page.request.patch(url, { data: { title: "Paint the boats" } });
  await page.request.post(`${url}/tasks`, {
    data: { input: [{ type: "text", text: "check the directory" }] },
  });
  await expect
    .poll(async () => (await (await page.request.get(url)).json()).session.pendingApprovalCount, {
      timeout: 30_000,
    })
    .toBe(1);
  const row = sidebarOf(page).locator(`[data-session-id="${sessionId}"]`);
  await expect(row.locator('[data-glyph="approvals"]')).toBeVisible();

  await rightClick(page, folderRow(page, "slips"));
  await page.keyboard.press("Backspace");
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("1 is waiting for your approval; archiving stops nothing.");
  await page.keyboard.press("Escape");
  await expect(ask).toHaveCount(0);

  await rightClick(page, row);
  await page.keyboard.press("a");
  await expect(page.getByText("Archived, still waiting for your approval")).toBeVisible();
  await expect(row).toHaveCount(0);
  const archived = page.getByRole("button", {
    name: "Archived chats: 1 waiting for you",
    exact: true,
  });
  await expect(archived).toBeVisible();

  await page.goto(`${BASE}/chat/${ids[QUIET]}`);
  await expect(archived.locator("[data-slot=corner-count]")).toHaveText("1");
  await expect(row).toHaveCount(0);
  await archived.click();
  await expect(
    page.locator('[data-slot="archived-list"]').getByRole("img", { name: "1 pending approval" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Waiting for you: Paint the boats" }).click();
  await expect(page).toHaveURL(new RegExp(sessionId));
  await expect(page.getByText("It is waiting for your approval.")).toBeVisible();

  // Its run stopped, it waits for nobody.
  await page.request.post(`${url}/abort`);
  await expect(page.getByRole("button", { name: "Archived chats", exact: true })).toBeVisible();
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

test("in a conversation the menu is about what is under the pointer", async ({ page }) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[REPLIED]}`);
  const reply = page.locator('[data-stream-block^="turn-"]').last();
  const words = reply.getByText("The tables are in order.");
  await expect(words).toBeVisible({ timeout: 30_000 });
  const clipboard = () => page.evaluate(() => navigator.clipboard.readText());
  const entries = async (target) => {
    await target.click({ button: "right" });
    await expect(openMenu(page)).toHaveCount(1);
    return openMenu(page).getByRole("menuitem").allInnerTexts();
  };
  const read = (texts) => texts.map((text) => text.replace(/\s+/g, " "));

  // What the menu is about is marked while it is open, and only then.
  const marked = page.locator("[data-menu-about]");

  // The reply: a press on a word acts on the whole of it, and leaves no word selected.
  expect(read(await entries(words))).toEqual([
    "Copy C",
    "Copy as plain text T",
    "Quote Q",
    "Fork chat from here F",
  ]);
  await expect(marked).toHaveCount(1);
  await expect(marked).toContainText("The tables are in order.");
  await expect(marked).toContainText("pnpm run harbour");
  expect(await page.evaluate(() => getSelection().toString())).toBe("");
  await page.keyboard.press("c");
  await expect(openMenu(page)).toHaveCount(0);
  await expect(marked).toHaveCount(0);
  await expect.poll(clipboard).toContain("The tables are in order.");
  await expect.poll(clipboard).toContain("Written to `plan.md`.");
  // The letter came from the keyboard, but no focus ring lands around the conversation: the focus
  // is back in the message box, which had it.
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
  // As plain text it is the words on the page, with no Markdown and no button of the code block.
  await entries(words);
  await page.keyboard.press("t");
  await expect.poll(clipboard).toContain("Written to plan.md.");
  const plain = await clipboard();
  expect(plain).toContain("They come from the harbour office, and the plan follows them.");
  expect(plain).toContain("pnpm run harbour");
  expect(plain).not.toMatch(/`|\]\(|Copy/);
  expect(await page.evaluate(() => getSelection().toString())).toBe("");

  // A fork is asked about first, as from the button under the reply.
  await entries(words);
  await page.keyboard.press("f");
  const question = page.getByRole("alertdialog", { name: "Fork chat from here" });
  await expect(question).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);

  // Its code block: the same letter copies the code alone.
  const code = reply.locator('[data-slot="code-block-code"]');
  expect(read(await entries(code))[0]).toBe("Copy code C");
  await expect(marked).toHaveAttribute("data-slot", "code-block");
  await page.keyboard.press("c");
  await expect.poll(clipboard).toMatch(/^pnpm run harbour\n?$/);

  // What the person wrote can be copied and quoted; a fork is cut at a reply.
  const prompt = page.locator('[data-slot="bubble-content"]').last();
  expect(read(await entries(prompt))).toEqual(["Copy C", "Quote Q"]);
  await expect(marked).toHaveAttribute("data-slot", "bubble-content");
  await page.keyboard.press("q");
  await expect(
    page.getByRole("button", { name: "Remove reference message menu test" }),
  ).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();

  // A web link, then a file: from its link and from its card, the same entries.
  const link = reply.getByRole("link", {
    name: "the harbour office",
    includeHidden: true,
  });
  expect(read(await entries(link))).toEqual(["Open in new tab W", "Copy link address L"]);
  await expect(marked).toHaveAttribute("href", "https://example.com/tides");
  await page.keyboard.press("l");
  await expect.poll(clipboard).toBe("https://example.com/tides");
  const file = reply.getByRole("link", {
    name: "the plan",
    includeHidden: true,
  });
  const card = reply.locator("[data-file-path]");
  const ofFile = ["Open O", "Copy relative path C", "Download D"];
  expect(read(await entries(card))).toEqual(ofFile);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);
  expect(read(await entries(file))).toEqual(ofFile);
  await page.keyboard.press("o");
  await expect(page.getByTestId("dock").getByText("plan.md").first()).toBeVisible();
});

/** The keys of the menu that is open, by their entries' words. */
const keysOf = async (page) => (await entriesOf(page)).map(([words, , key]) => [words, key]);

test("a terminal copies and pastes from its menu, and its tab asks before it ends the shell", async ({
  page,
}) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[QUIET]}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused({
    timeout: 60_000,
  });
  await page.keyboard.press("Control+Backquote");
  const screen = page.locator('[data-testid="dock-terminal-body"][data-status="ready"]');
  await expect(screen).toBeVisible({ timeout: 60_000 });
  const rightClickScreen = async () => {
    await screen.click({ button: "right", position: { x: 220, y: 220 } });
    await expect(openMenu(page)).toBeVisible();
  };

  await page.evaluate(() => navigator.clipboard.writeText("echo tide-$((40 + 2))"));
  await rightClickScreen();
  expect(await keysOf(page), "nothing selected").toEqual([
    ["Paste", "v"],
    ["Select all", "a"],
  ]);
  await page.keyboard.press("v");
  await expect(openMenu(page)).toHaveCount(0);
  // The cursor is back in the shell, and the letter of the menu did not reach it.
  await page.keyboard.press("Enter");
  await expect(screen).toContainText("tide-42", { timeout: 30_000 });
  await rightClickScreen();
  await page.keyboard.press("a");
  await expect(openMenu(page)).toHaveCount(0);
  await rightClickScreen();
  await expect.poll(async () => (await keysOf(page))[0]).toEqual(["Copy", "c"]);
  await page.keyboard.press("c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("\ntide-42");

  const shell = page.getByTestId("terminal-tab");
  await shell.click({ button: "right" });
  expect(await keysOf(page)).toEqual([
    ["New terminal", "n"],
    ["Copy path", "c"],
    ["Kill this terminal", "x"],
  ]);
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(folderPath);
  await shell.click({ button: "right" });
  await page.keyboard.press("n");
  await expect(shell).toHaveCount(2);
  await shell.last().click({ button: "right" });
  await page.keyboard.press("x");
  await page.getByRole("button", { name: "Kill this terminal", exact: true }).last().click();
  await expect(shell).toHaveCount(1);
});

test("a file, a folder and the empty space of the Files panel", async ({ page }) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[QUIET]}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused({
    timeout: 60_000,
  });
  await page.keyboard.press("Control+Backquote");
  await page.getByRole("button", { name: "Add panel" }).first().click({ timeout: 60_000 });
  await page.getByRole("menuitem", { name: "Files" }).click();
  const panel = page.locator("[data-dock-panel]").filter({ hasText: "plan.md" });
  const row = panel.getByText("plan.md", { exact: true }).first();
  await expect(row).toBeVisible({ timeout: 30_000 });

  await row.click({ button: "right" });
  expect(await keysOf(page), "a file").toEqual([
    ["Open", "o"],
    ["Rename or move", "r"],
    ["Add to conversation", "a"],
    ["Copy relative path", "c"],
    ["Download", "d"],
    ["Delete", "backspace"],
  ]);
  await page.keyboard.press("c");
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe("plan.md");
  // ⌫ asks, and what it asks about is still there after Cancel.
  await row.click({ button: "right" });
  await page.keyboard.press("Backspace");
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await expect(row).toBeVisible();

  // Under the last row, wherever the panel stands.
  const tree = panel.getByLabel("File tree", { exact: true });
  const last = await tree.getByRole("treeitem").last().boundingBox();
  await page.mouse.click(last.x + 80, last.y + last.height + 24, {
    button: "right",
  });
  expect(await keysOf(page), "the empty space").toEqual([
    ["New text file", "n"],
    ["New folder", "f"],
    ["Upload", "u"],
    ["Refresh", "r"],
  ]);
  await page.keyboard.press("f");
  const name = page.getByRole("dialog").getByRole("textbox");
  await name.fill(`tides-${process.pid}`);
  await name.press("Enter");
  // Made and opened, so the path over the tree names it too.
  const folder = tree.getByText(`tides-${process.pid}`, { exact: true });
  await expect(folder).toBeVisible();
  await folder.click({ button: "right" });
  expect(await keysOf(page), "a folder").toEqual([
    ["New text file", "n"],
    ["New folder", "f"],
    ["Upload here", "u"],
    ["Rename or move", "r"],
    ["Add to conversation", "a"],
    ["Copy relative path", "c"],
  ]);
});
