/**
 * A conversation that is deleted while it is open, in a real browser with two windows. What a
 * person types in it must never reach another conversation.
 *
 * Seeded: two conversations of one Agent and one of another, every one titled, no message sent. The
 * stand-in model on this machine is the only one the account knows; the spec stops if it is not.
 *
 * - Given the same conversation in two windows, when it is deleted in the second while a person
 *   types in the first, the first stays where it is and says so. The words go on in a box on that
 *   page without a letter missing, Enter sends nothing, and they start a new chat, unsent.
 * - Given a message in the queue, words in the box and a file beside them when the conversation
 *   goes, all three are on its page and go along into the new chat.
 * - Given a conversation whose Agent is deleted elsewhere, its page says the same.
 * - Given a tool beside the conversation, when it is deleted from its own window's list, the next
 *   conversation opens, without the words.
 * - Given a conversation visited before, when a deletion leads to it, its message box leaves the
 *   keyboard alone; opened by hand, it takes it.
 * - Given a conversation that was visited and left, when it is deleted from the list, Back finds a
 *   page that says so and has the words.
 *
 * Standalone spec: shares one server with the other specs, so it registers its own user.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
const WORDS = "The harbour lamps are lit at eight and the ferry waits for them";

/** The message box of the page in front (a page that is leaving keeps its own, without the mark). */
const box = (page) => page.locator('[data-pane] [data-slot="composer"] textarea');
const gone = (page) => page.getByRole("alert").filter({ hasText: "This conversation was deleted" });
const kept = (page) => page.getByLabel("What you typed and did not send");
const row = (page, id) => page.locator("aside").first().locator(`[data-session-id="${id}"]`);

async function seed(page, name) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, P);
  await setAccountPrefs(page.request, { lang: "en" });
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects.projects[0].projectId}`;
  // A new account has the catalog's groups, each with its public address: only the mock stays.
  const table = async () => (await page.request.get(`${project}/models`)).json();
  const groups = Object.keys((await table()).providers);
  const put = await page.request.put(`${project}/models`, {
    data: {
      providers: Object.fromEntries(groups.map((id) => [id, { baseUrl: null }])),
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
  const addresses = JSON.stringify(await table()).match(/https?:[^"]+/g);
  expect([...new Set(addresses)], "addresses a model could be asked at").toEqual([MOCK]);
  const made = await page.request.post(`${project}/agents`, {
    data: { agentId: "pilot", name: "Pilot" },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const create = async (agentId, title) => {
    const res = await page.request.post(`${project}/agents/${agentId}/sessions`, { data: {} });
    expect(res.ok(), `create ${title}: ${await res.text()}`).toBeTruthy();
    const { sessionId } = (await res.json()).session;
    await page.request.patch(`${BASE}/api/sessions/${sessionId}`, { data: { title } });
    return sessionId;
  };
  // The page calls the API over its socket, so a sent message is a frame, not a request.
  const sent = [];
  page.on("websocket", (socket) =>
    socket.on("framesent", ({ payload }) => {
      const task = /"method":"POST","path":"([^"?]+\/tasks)[^"]*"/.exec(String(payload));
      if (task) sent.push(task[1]);
    }),
  );
  return {
    project,
    sent,
    other: await create("default_agent", "Letters to the lighthouse"),
    open: await create("default_agent", "Tides at the harbour"),
    pilot: await create("pilot", "Ferry times"),
  };
}

/** Deletes a conversation from the list, as a person does. */
async function deleteFromList(page, id) {
  await row(page, id).click({ button: "right", position: { x: 60, y: 12 } });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).click();
}

test("what is typed while another window deletes the conversation never reaches another one", async ({
  page,
  context,
}) => {
  const { open, other, sent } = await seed(page, "deletedelsewhere");
  await page.goto(`${BASE}/chat/${open}`);
  await expect(box(page)).toBeFocused();
  const second = await context.newPage();
  await second.goto(`${BASE}/chat/${other}`);
  await expect(row(second, open)).toBeVisible();

  await page.keyboard.type(WORDS.slice(0, 20));
  const typing = page.keyboard.type(WORDS.slice(20), { delay: 60 });
  await deleteFromList(second, open);
  await expect(gone(page)).toBeVisible();
  await typing;
  await page.keyboard.press("Enter");

  await expect(page).toHaveURL(new RegExp(`/chat/${open}$`));
  // Enter began a line, there as in any text.
  const words = `${WORDS}\n`;
  await expect(kept(page)).toHaveValue(words);
  expect(sent).toEqual([]);

  // Every reload has the words too; they start a new chat, unsent.
  for (let reload = 0; reload < 2; reload++) {
    await page.reload();
    await expect(kept(page)).toHaveValue(words);
  }
  await page.getByRole("button", { name: "Start a new chat with it" }).click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  await expect(box(page)).toHaveValue(words);
  expect(sent).toEqual([]);
  // They went along: the page they come from has them no more.
  await page.goBack();
  await expect(page.getByRole("button", { name: "New chat", exact: true }).last()).toBeVisible();
  await expect(kept(page)).toHaveCount(0);
  await row(page, other).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${other}$`));
  await expect(box(page)).toHaveValue("");

  // What the person does send is seen, so the empty lists above say something.
  await box(page).fill("for the lighthouse");
  await page.keyboard.press("Enter");
  await expect.poll(() => sent).toEqual([`/api/sessions/${other}/tasks`]);
});

test("a queued message, the words in the box and a file go along into the new chat", async ({
  page,
}) => {
  const { open, sent } = await seed(page, "deletedqueue");
  await page.goto(`${BASE}/chat/${open}`);
  await expect(box(page)).toBeFocused();
  // Its answer takes about eight seconds, and what is sent meanwhile waits.
  await page.keyboard.type("slow text test");
  await page.keyboard.press("Enter");
  await expect(page.getByText("chunk-1", { exact: false }).first()).toBeVisible();
  await page.keyboard.type("After that the buoys");
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveValue("");
  await expect(page.getByText("After that the buoys")).toBeVisible();
  await page.keyboard.type("and the lamps");
  await page
    .locator("[data-pane] input[type=file]:not([accept])")
    .setInputFiles([{ name: "lamps.csv", mimeType: "text/csv", buffer: Buffer.from("a,b") }]);
  await expect(page.getByText("lamps.csv")).toBeVisible();
  const before = [...sent];
  const res = await page.request.delete(`${BASE}/api/sessions/${open}`);
  expect(res.ok(), await res.text()).toBeTruthy();

  await expect(gone(page)).toBeVisible();
  // The end of the run can bring the queued message back into the box first, a line above the words.
  await expect(kept(page)).toHaveValue(/^After that the buoys\n{1,2}and the lamps$/);
  const words = await kept(page).inputValue();
  await expect(page.getByText("lamps.csv")).toBeVisible();
  // This browser keeps all of it for a reload.
  await page.reload();
  await expect(kept(page)).toHaveValue(words);
  await expect(page.getByText("lamps.csv")).toBeVisible();
  await page.getByRole("button", { name: "Start a new chat with it" }).click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  await expect(box(page)).toHaveValue(words);
  // In front, too, the page that is leaving still has it.
  const file = page.locator("[data-pane]").getByText("lamps.csv");
  await expect(file).toBeVisible();
  expect(sent).toEqual(before);
  // All of it went along: the page it comes from has nothing any more.
  await page.goBack();
  await expect(page.getByRole("button", { name: "New chat", exact: true }).last()).toBeVisible();
  await expect(kept(page)).toHaveCount(0);
  await expect(file).toHaveCount(0);
});

test("the page of a conversation whose Agent was deleted says so", async ({ page }) => {
  const { project, pilot } = await seed(page, "deletedagent");
  await page.goto(`${BASE}/chat/${pilot}`);
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(WORDS);
  const res = await page.request.delete(`${project}/agents/pilot`);
  expect(res.ok(), await res.text()).toBeTruthy();
  await expect(gone(page)).toBeVisible();
  await expect(kept(page)).toHaveValue(WORDS);
  await expect(page).toHaveURL(new RegExp(`/chat/${pilot}$`));
});

test("deleting the open conversation beside a tool opens the next one, without the words", async ({
  page,
}) => {
  const { open, other } = await seed(page, "deletedbeside");
  await page.goto(`${BASE}/chat/${open}`);
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(WORDS);
  await page.getByRole("button", { name: "Shortcuts", exact: true }).click();
  await page.getByTestId("dock-launcher-open-app-center").click();
  await expect(page).toHaveURL(/beside=/);
  await deleteFromList(page, open);
  await expect(page).toHaveURL(new RegExp(other));
  await expect(gone(page)).toHaveCount(0);
  await expect(box(page)).toBeVisible();
  await expect(box(page)).toHaveValue("");
});

test("the conversation a deletion leads to has no keyboard until it is opened by hand", async ({
  page,
}) => {
  const { open, other, pilot } = await seed(page, "deletedhere");
  // Visited before, so its page is there already when the deletion leads to it.
  await page.goto(`${BASE}/chat/${other}`);
  await expect(box(page)).toBeFocused();
  await row(page, open).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${open}$`));
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(WORDS);
  await deleteFromList(page, open);
  await expect(page).toHaveURL(new RegExp(other));
  await expect(gone(page)).toHaveCount(0);
  await expect(box(page)).toBeVisible();
  // A box takes the keyboard a few frames after its page has come up, if it does.
  await page.waitForTimeout(500);
  await page.keyboard.type("more");
  await expect(box(page)).toHaveValue("");
  await row(page, pilot).click();
  await expect(page).toHaveURL(new RegExp(pilot));
  await expect(box(page)).toBeFocused();
  await row(page, other).click();
  await expect(page).toHaveURL(new RegExp(other));
  await expect(box(page)).toBeFocused();
});

test("after a delete from the title the keyboard goes on in the page", async ({ page }) => {
  const { open, other } = await seed(page, "deletedtitle");
  await page.goto(`${BASE}/chat/${open}`);
  await expect(box(page)).toBeFocused();
  // Folded, the sidebar has no row that could take the focus either.
  await page.keyboard.press("ControlOrMeta+b");
  await expect(page.locator('.ui-shell[data-sidebar="collapsed"]')).toBeVisible();
  await page.locator("[data-pane] [data-session-toolbar] h1").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(other));
  // The address changes a moment before the page does.
  await expect(page.locator("[data-pane] [data-session-toolbar] h1")).toHaveText(
    "Letters to the lighthouse",
  );
  await expect(page.locator("main")).toBeFocused();
  await page.keyboard.press("Tab");
  expect(await page.evaluate(() => document.activeElement.closest("main") !== null)).toBe(true);
});

test("Back to a conversation that was deleted from the list says so and has the words", async ({
  page,
}) => {
  const { open, other } = await seed(page, "deletedbehind");
  await page.goto(`${BASE}/chat/${open}`);
  await expect(box(page)).toBeFocused();
  await page.keyboard.type(WORDS);
  await row(page, other).click();
  await expect(page).toHaveURL(new RegExp(`/chat/${other}$`));
  await expect(box(page)).toHaveValue("");
  await deleteFromList(page, open);
  await expect(row(page, open)).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/chat/${other}$`));
  await page.goBack();
  await expect(gone(page)).toBeVisible();
  await expect(kept(page)).toHaveValue(WORDS);
});
