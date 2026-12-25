/**
 * The right-click menus and their keys, place by place, in a real browser.
 *
 * Seeded: two folders of two conversations each, one of them with a finished reply that holds
 * words, a web link, a file and a code block.
 *
 * - A right-click on a conversation, a folder, an Agent's group or the New chat row opens the menu
 *   at the pointer, inside the window, and the row stays marked until it closes. Search, which has
 *   nothing of its own to offer, opens none.
 * - The row's "…" opens the same entries with the same keys, on a click and on a right-click.
 * - Each key does its entry's work: from the right-click menu, from "…", and with a Chinese input
 *   method on. ⌫ asks before anything goes; archiving can be taken back from its line, or by ⌘Z.
 *   Rename takes the whole old name. A row that leaves hands the focus to the next one.
 * - Archiving over a slow link moves nobody who has opened another conversation by then, and neither
 *   does undoing it; a refused archive says so. ⌘Z in a message box emptied since is the box's own.
 * - A letter pressed right after a conversation was opened and right-clicked is the menu's, also when
 *   the conversation comes on screen before the menu has the focus; the message box has it afterwards.
 * - Archiving stops no work: a conversation that waits for an approval says so in that line, and
 *   deleting its folder names it before the press. After a reload too, the Archived chats button
 *   counts it, folded with a dot and the count in its name, and the start page and the top of the
 *   archived chats open it.
 * - A parked draft has a menu too; its heading, which has none, selects no word on a right-click.
 * - The same key pressed with no menu open does nothing, and no app shortcut runs behind a menu.
 * - An entry that can't be used now says why where its key would stand.
 * - Every key drawn in a menu is the key that menu answers to.
 * - A menu opened while a person writes gives the message box its focus back as it closes, on a key,
 *   on Escape and on a press beside it: what is typed next is in the message.
 * - The menu of a conversation that was just clicked stays as that conversation comes on screen, and
 *   the letter pressed next is the menu's, not the message box's, also before the menu has the focus.
 *   Closed with Escape, it gives the keyboard to that conversation's message box.
 * - What is typed without a pause after New chat was pressed in a folder's menu, opened by a
 *   right-click or from "…", with the mouse or its key, is in the new chat's box, every letter in
 *   order, and the conversation that was left keeps its draft as it was.
 * - In a conversation the menu is about the thing under the pointer: a message or its code block
 *   (copy, quote, fork at a reply), a web link, a file from its link or its card, marked while the
 *   menu is open. A press selects no word the menu would then be about, and a place with nothing to
 *   act on opens no menu.
 * - A panel's tab, a terminal and its tab, and the files of the Files panel answer the same way.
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

test("a conversation's menu opens at the pointer, marks its row, and is the same from its button", async ({
  page,
}) => {
  await openApp(page);
  // A row that is not the open conversation's, which has its fill anyway.
  const quiet = chat(page, QUIET);
  const fill = () => quiet.evaluate((el) => getComputedStyle(el).backgroundColor);
  const rest = await fill();
  await rightClick(page, quiet);
  // The pointer leaves the row for the menu: the mark is the menu's, not the hover's.
  await entry(page, "Rename").hover();
  await expect.poll(fill).not.toBe(rest);
  // Its fill is the row's one mark: a second layer over it reads as the open conversation.
  const layers = await quiet.evaluate((el) =>
    [el.closest("li"), el].map((part) => getComputedStyle(part).backgroundImage),
  );
  expect(layers).toEqual(["none", "none"]);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);

  const row = chat(page, REPLIED);
  const at = await rightClick(page, row);
  const box = await openMenu(page).boundingBox();
  expect(Math.abs(box.x - at.x), "opens at the pointer, across").toBeLessThan(8);
  expect(Math.abs(box.y - at.y), "opens at the pointer, down").toBeLessThan(8);
  expect(await entriesOf(page)).toEqual(CHAT_ENTRIES);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);

  const more = row.locator("xpath=ancestor::li").getByRole("button", { name: "More actions" });
  for (const button of ["left", "right"]) {
    await row.hover();
    await more.click({ button });
    expect(await entriesOf(page), `${button}-click on the button`).toEqual(CHAT_ENTRIES);
    await page.keyboard.press("Escape");
    await expect(openMenu(page)).toHaveCount(0);
  }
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

test("Fork copies a conversation with a reply, and says why it can't on one without", async ({
  page,
}) => {
  await openApp(page);
  await rightClick(page, chat(page, QUIET));
  await expect(entry(page, "Fork")).toHaveAttribute("aria-disabled", "true");
  await expect(entry(page, "Fork")).toContainText("No reply yet");
  await page.keyboard.press("f");
  await expect(openMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");

  await rightClick(page, chat(page, REPLIED));
  await page.keyboard.press("f");
  const copy = sidebarOf(page).locator('[data-testid="session-row"]', {
    hasText: `${REPLIED} (1)`,
  });
  await expect(copy).toHaveAttribute("aria-current", "page");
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
    data: { workspace, provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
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

  // Folded, the sidebar shows no conversations: a dot on its button says so, and how much waits is in
  // the button's name.
  const toggle = page.locator("[data-sidebar-toggle]");
  const dot = toggle.locator("[data-slot=corner-dot]");
  await expect(dot).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+b");
  await expect(dot).toBeVisible();
  await expect(toggle).toHaveAccessibleName(/ · 1 waiting for you(;|$)/);
  // The conversation on screen asks there itself.
  const elsewhere = page.url();
  await page.goto(`${BASE}/chat/${sessionId}`);
  await expect(page.locator("[data-pane] [data-session-toolbar]")).toContainText("Paint the boats");
  await expect(toggle).not.toHaveAccessibleName(/waiting for you/);
  await page.goto(elsewhere);
  await expect(toggle).toHaveAccessibleName(/ · 1 waiting for you(;|$)/);
  await page.keyboard.press("ControlOrMeta+b");
  await expect(dot).toHaveCount(0);
  await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);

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
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.locator('.ui-shell[data-sidebar="collapsed"]')).toHaveCount(1);
  // Its icon is there in the folded sidebar too, and says it itself.
  await expect(archived.locator("[data-slot=corner-dot]")).toBeVisible();
  await expect(dot).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+b");
  await sidebarOf(page).getByRole("button", { name: "New chat", exact: true }).first().click();
  await expect(page.locator('[data-slot="waiting"]')).toContainText("Paint the boats");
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

test("a parked draft can be discarded from its menu", async ({ page }) => {
  await openApp(page);
  const nav = sidebarOf(page).getByRole("button", { name: "New chat", exact: true });
  await nav.click();
  // The conversation that is left stands until New chat is drawn, with its own message box.
  await expect(page).toHaveURL(/\/chat\/new$/);
  const message = page.getByRole("textbox", { name: "Message" });
  await expect(message).toHaveCount(1);
  await message.fill("Ask about the lanterns");
  await nav.click();
  const draft = sidebarOf(page).locator("[data-draft-id]", { hasText: "Ask about the lanterns" });
  await expect(draft).toBeVisible();

  const heading = sidebarOf(page).getByRole("button", { name: "Drafts", exact: true });
  await heading.click({ button: "right" });
  await expect(openMenu(page)).toHaveCount(0);
  expect(await page.evaluate(() => String(getSelection()))).toBe("");

  await rightClick(page, draft);
  expect((await entriesOf(page)).map(([words, , key]) => [words, key])).toEqual([
    ["Delete draft", "backspace"],
  ]);
  await page.keyboard.press("Backspace");
  const ask = page.getByRole("alertdialog");
  await ask.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(draft).toHaveCount(0);
});

test("New chat opens in a tab of its own, and Search has no menu", async ({ page }) => {
  await openApp(page);
  const nav = (name) =>
    sidebarOf(page).getByRole("button", { name, exact: true, includeHidden: true });
  const opened = page.waitForEvent("popup");
  await rightClick(page, nav("New chat"));
  await page.keyboard.press("w");
  expect((await opened).url()).toContain("/chat/new");
  await page
    .locator('[data-slot="window-nav"]')
    .getByRole("button", { name: "Search", exact: true })
    .click({ button: "right" });
  await expect(openMenu(page)).toHaveCount(0);
});

test("the menu stays inside a small window and shows its last entry", async ({ page }) => {
  await page.setViewportSize({ width: 800, height: 420 });
  await openApp(page);
  await rightClick(page, chat(page, REPLIED));
  const box = await openMenu(page).boundingBox();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(800);
  expect(box.y + box.height).toBeLessThanOrEqual(420);
  await page.keyboard.press("End");
  await expect(entry(page, "Delete")).toBeFocused();
  await expect(entry(page, "Delete")).toBeInViewport({ ratio: 1 });
});

test("a person writes on after a menu has closed", async ({ page }) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[REPLIED]}`);
  const words = page
    .locator('[data-stream-block^="turn-"]')
    .last()
    .getByText("The tables are in order.");
  await expect(words).toBeVisible({ timeout: 30_000 });
  // Not the stand-in that takes what is typed while New chat is on its way.
  const message = page.locator('[data-slot="composer"] textarea').filter({ visible: true });
  await message.fill("Compare");
  const closings = [
    [chat(page, QUIET), () => page.keyboard.press("c")],
    [chat(page, QUIET), () => page.keyboard.press("Escape")],
    [chat(page, QUIET), () => page.mouse.click(900, 200)],
    [folderRow(page, "harbour"), () => page.keyboard.press("c")],
    [words, () => page.keyboard.press("c")],
    [words, () => page.keyboard.press("Escape")],
  ];
  for (const [thing, close] of closings) {
    await thing.click({ button: "right" });
    await expect(openMenu(page)).toBeVisible();
    await close();
    // With no wait: the menu is still fading out.
    await page.keyboard.type(" it");
  }
  await expect(message).toHaveValue("Compare it it it it it it");

  // A second menu opened while the first still fades keeps the focus, so its keys are its own.
  await chat(page, QUIET).click({ button: "right" });
  await expect(openMenu(page)).toBeVisible();
  await page.mouse.click(900, 200);
  await folderRow(page, "harbour").click({ button: "right" });
  await expect(openMenu(page).getByRole("menuitem", { name: "Copy path" })).toBeVisible();
  await expect(page.locator('[role="menu"]')).toHaveCount(1);
  await page.keyboard.press("c");
  await expect(openMenu(page)).toHaveCount(0);
  await expect(message).toHaveValue("Compare it it it it it it");

  // Opened from the keyboard, it goes back to the row.
  await chat(page, QUIET).focus();
  await page.keyboard.press("Shift+F10");
  await expect(openMenu(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chat(page, QUIET)).toBeFocused();

  // New chat on a folder: its own message box has the focus.
  await rightClick(page, folderRow(page, "harbour"));
  await page.keyboard.press("n");
  await expect(page).toHaveURL(/\/chat\/new/);
  // Not that of the page left behind.
  await expect(page.locator('[data-pane] [data-slot="composer"] textarea')).toBeFocused();
  await expect(message).toHaveCount(1);
});

test("a letter pressed as soon as a menu is there is the menu's, on a busy machine too", async ({
  page,
}) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[REPLIED]}`);
  const message = page.getByRole("textbox", { name: "Message" });
  await message.fill("Compare");
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const copyFrom = async (row) => {
    const { x, y, height } = await row.boundingBox();
    const at = { x: x + 60, y: y + height / 2, button: "right", clickCount: 1 };
    const c = { key: "c", code: "KeyC", windowsVirtualKeyCode: 67 };
    await page.mouse.move(at.x, at.y);
    // Sent in one go: the key waits behind the press that opens the menu.
    await Promise.all([
      cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", ...at }),
      cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", ...at }),
      cdp.send("Input.dispatchKeyEvent", { type: "keyDown", text: "c", ...c }),
      cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...c }),
    ]);
  };
  for (let round = 0; round < 6; round++) {
    await copyFrom(chat(page, QUIET));
    // The first one still fades out as the second opens.
    await copyFrom(folderRow(page, "harbour"));
    await expect(page.locator('[role="menu"]')).toHaveCount(0);
  }
  await expect(message).toHaveValue("Compare");
  await expect(message).toBeFocused();
});

/**
 * Clicks a conversation and right-clicks it when it has been asked for and is not there yet, or
 * `atOnce`, before even that. Returns its message box, once it is there, with the menu still open.
 */
async function rightClickOnItsWay(page, atOnce = false) {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[REPLIED]}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused();
  const box = page
    .locator(`[data-workspace-page="chat:${ids[QUIET]}"][data-pane] textarea`)
    .first();
  const row = chat(page, QUIET);
  await row.evaluate(
    (el, { id, atOnce }) => {
      const { x, y } = el.getBoundingClientRect();
      const init = { bubbles: true, cancelable: true, button: 2, clientX: x + 60, clientY: y + 12 };
      const open = () => {
        const there = `[data-workspace-page="chat:${id}"][data-pane]`;
        window.__isEarly =
          document.querySelector(there) === null && location.pathname.endsWith(id) !== atOnce;
        el.dispatchEvent(new MouseEvent("contextmenu", init));
      };
      if (atOnce)
        return window.addEventListener("click", () => queueMicrotask(open), { once: true });
      const { pushState } = history;
      history.pushState = function (...args) {
        history.pushState = pushState;
        pushState.apply(this, args);
        setTimeout(open);
      };
    },
    { id: ids[QUIET], atOnce },
  );
  await row.click();
  await expect(box).toBeVisible();
  expect(await page.evaluate(() => window.__isEarly)).toBe(true);
  await page.waitForTimeout(500);
  await expect(openMenu(page)).toHaveCount(1);
  return box;
}

for (const atOnce of [false, true])
  test(`the menu of a conversation just clicked stays as the conversation comes on screen${atOnce ? ", also when opened at once" : ""}`, async ({
    page,
  }) => {
    await rightClickOnItsWay(page, atOnce);
    await page.keyboard.press("a");
    await expect(chat(page, QUIET)).toHaveCount(0);
    await page.getByRole("button", { name: "Undo" }).click();
    await expect(chat(page, QUIET)).toBeVisible();
  });

test("the menu of a conversation just clicked gives the keyboard to its message box", async ({
  page,
}) => {
  const box = await rightClickOnItsWay(page);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);
  await expect(box).toBeFocused();
  await page.keyboard.type("Low tide");
  await expect(box).toHaveValue("Low tide");
  await box.fill("");
});

test("a letter is the menu's when the conversation comes before the menu has the focus", async ({
  page,
}) => {
  // A menu gets the focus a frame after it opens, which can be long on a busy machine.
  await page.addInitScript(() => {
    const { focus } = HTMLElement.prototype;
    let late = [];
    HTMLElement.prototype.focus = function (options) {
      if (late === null || this.getAttribute("role") !== "menu") focus.call(this, options);
      else late.push(() => this.isConnected && focus.call(this, options));
    };
    window.__goOn = () => {
      for (const run of late) run();
      late = null;
    };
  });
  await rightClickOnItsWay(page);
  await page.keyboard.press("a");
  await page.evaluate(() => window.__goOn());
  await expect(chat(page, QUIET)).toHaveCount(0);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(chat(page, QUIET)).toBeVisible();
});

test("words typed at once after New chat in a folder's menu are in the new chat", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await openApp(page);
  const message = page.locator('[data-pane] [data-slot="composer"] textarea');
  const folder = folderRow(page, "harbour");
  const ways = {
    "right-click": () => rightClick(page, folder),
    "the … button": async () => {
      await folder.hover();
      const item = folder.locator('xpath=ancestor::*[@data-sidebar="menu-item"][1]');
      await item.locator('[data-sidebar="menu-action"]').click();
      await expect(openMenu(page)).toBeVisible();
    },
    "the … button with a key": async () => {
      const item = folder.locator('xpath=ancestor::*[@data-sidebar="menu-item"][1]');
      await item.locator('[data-sidebar="menu-action"]').focus();
      await page.keyboard.press("Enter");
      await expect(openMenu(page)).toBeVisible();
    },
  };
  const presses = {
    "a click": () => entry(page, "New chat").click(),
    "its key": () => page.keyboard.press("n"),
  };
  const slow = await page.context().newCDPSession(page);
  for (const [way, open] of Object.entries(ways)) {
    for (const [press, choose] of Object.entries(presses)) {
      for (const rate of [1, 6]) {
        const how = `${way}, ${press}, slowed ${rate} times`;
        await page.goto(`${BASE}/chat/${ids[QUIET]}`);
        await message.fill("the old draft");
        await open();
        await slow.send("Emulation.setCPUThrottlingRate", { rate });
        await choose();
        await page.keyboard.type("every letter of it", { delay: 20 });
        await slow.send("Emulation.setCPUThrottlingRate", { rate: 1 });
        await expect(page).toHaveURL(/\/chat\/new/);
        await expect(message, how).toHaveCount(1);
        await expect(message, how).toHaveValue("every letter of it");
        await expect(message, how).toBeFocused();
        await message.fill("");
        await chat(page, QUIET).click();
        await expect(page).toHaveURL(new RegExp(ids[QUIET]));
        await expect(message, how).toHaveCount(1);
        await expect(message, how).toHaveValue("the old draft");
        await message.fill("");
      }
    }
  }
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
  const link = reply.getByRole("link", { name: "the harbour office", includeHidden: true });
  expect(read(await entries(link))).toEqual(["Open in new tab W", "Copy link address L"]);
  await expect(marked).toHaveAttribute("href", "https://example.com/tides");
  await page.keyboard.press("l");
  await expect.poll(clipboard).toBe("https://example.com/tides");
  const file = reply.getByRole("link", { name: "the plan", includeHidden: true });
  const card = reply.locator("[data-file-path]");
  const ofFile = ["Open O", "Copy relative path C", "Download D"];
  expect(read(await entries(card))).toEqual(ofFile);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);
  expect(read(await entries(file))).toEqual(ofFile);
  await page.keyboard.press("o");
  await expect(page.getByTestId("dock").getByText("plan.md").first()).toBeVisible();
});

test("a reply forks from its own menu, and a selection has its own entries", async ({ page }) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[REPLIED]}`);
  const words = page
    .locator('[data-stream-block^="turn-"]')
    .last()
    .getByText("The tables are in order.");
  await expect(words).toBeVisible({ timeout: 30_000 });

  await words.selectText();
  await words.click({ button: "right" });
  await expect(openMenu(page).getByRole("menuitem")).toHaveCount(2);
  await page.keyboard.press("c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("The tables are in order.");

  // One word of the line, then a press on another: the reply is meant.
  await words.evaluate((el) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
    getSelection().setBaseAndExtent(text, 4, text, 10);
  });
  expect(await page.evaluate(() => getSelection().toString())).toBe("tables");
  await words.click({ button: "right", position: { x: 140, y: 10 } });
  await expect(openMenu(page).getByRole("menuitem")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);

  // The words stay selected while something else is right-clicked: the menu is that thing's, and
  // the highlight goes, since it is not what the menu acts on.
  const reply = page.locator('[data-stream-block^="turn-"]').last();
  for (const [target, first] of [
    [reply.locator('[data-slot="code-block-code"]'), "Copy code"],
    [reply.locator("[data-file-path]"), "Open"],
    [reply.getByRole("link", { name: "the harbour office" }), "Open in new tab"],
    [reply.getByText("Written to"), "Copy"],
  ]) {
    await words.selectText();
    await target.click({ button: "right" });
    await expect(openMenu(page)).toHaveCount(1);
    expect((await entriesOf(page))[0][0]).toBe(first);
    expect(await page.evaluate(() => getSelection().toString())).toBe("");
    await page.keyboard.press("Escape");
    await expect(openMenu(page)).toHaveCount(0);
  }
  await words.selectText();
  await page.locator('[data-slot="bubble-content"]').last().click({ button: "right" });
  await expect(openMenu(page).getByRole("menuitem")).toHaveCount(2);
  await page.keyboard.press("c");
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("message menu test");

  await words.click({ button: "right" });
  await expect(openMenu(page).getByRole("menuitem")).toHaveCount(4);
  await page.keyboard.press("f");
  await expect(page).not.toHaveURL(new RegExp(ids[REPLIED]));
  await expect(page).toHaveURL(/\/chat\/session-/);
  await expect(words).toBeVisible();
});

/** The keys of the menu that is open, by their entries' words. */
const keysOf = async (page) => (await entriesOf(page)).map(([words, , key]) => [words, key]);

test("a panel's tab has the header's moves on that tab, and closing", async ({ page }) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[QUIET]}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused({ timeout: 60_000 });
  await page.keyboard.press("Control+Backquote");
  const tab = (name) => page.locator('[data-testid="dock-tab"]').filter({ hasText: name });
  await expect(tab("Terminal")).toBeVisible({ timeout: 60_000 });
  const addPanel = page.getByRole("button", { name: "Add panel" }).first();

  await tab("Terminal").click({ button: "right" });
  expect(await keysOf(page), "the only tab").toEqual([
    ["Full screen", "f"],
    ["Move to the bottom", "m"],
    ["Close panel", "x"],
  ]);
  await expect(tab("Terminal"), "the tab the menu is about").toHaveAttribute("data-popup-open", "");
  await page.keyboard.press("Escape");
  await expect(openMenu(page)).toHaveCount(0);

  await addPanel.click();
  await page.getByRole("menuitem", { name: "Files" }).click();
  await expect(tab("Files")).toBeVisible();
  await tab("Files").click({ button: "right" });
  expect((await keysOf(page)).at(-1)).toEqual(["Close other panels", "o"]);
  await page.keyboard.press("o");
  await expect(tab("Terminal")).toHaveCount(0);
  await expect(tab("Files")).toBeVisible();

  // To the other edge and back, then full screen and out.
  for (const place of ["Move to the bottom", "Move to the right"]) {
    await tab("Files").click({ button: "right" });
    expect((await keysOf(page))[1]).toEqual([place, "m"]);
    await page.keyboard.press("m");
    await expect(openMenu(page)).toHaveCount(0);
  }
  await tab("Files").click({ button: "right" });
  await page.keyboard.press("f");
  await expect(page.getByTestId("dock-fullscreen")).toHaveAttribute("aria-pressed", "true");
  await tab("Files").click({ button: "right" });
  expect(await keysOf(page), "full screen has no other edge").toEqual([
    ["Exit full screen", "f"],
    ["Close panel", "x"],
  ]);
  await page.keyboard.press("f");
  await expect(page.getByTestId("dock-fullscreen")).toHaveAttribute("aria-pressed", "false");
  await tab("Files").click({ button: "right" });
  await page.keyboard.press("x");
  await expect(tab("Files")).toHaveCount(0);
});

test("a terminal copies and pastes from its menu, and its tab asks before it ends the shell", async ({
  page,
}) => {
  await openApp(page);
  await page.goto(`${BASE}/chat/${ids[QUIET]}`);
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused({ timeout: 60_000 });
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
  await expect(page.getByRole("textbox", { name: "Message" })).toBeFocused({ timeout: 60_000 });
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
  await page.mouse.click(last.x + 80, last.y + last.height + 24, { button: "right" });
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
