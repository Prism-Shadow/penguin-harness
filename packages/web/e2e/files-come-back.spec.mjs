/**
 * Files as they were left, in the first frame painted when one comes back to its conversation while
 * the server takes its time to answer:
 * - The folders are unfolded, the list stands at its place, the panel's head names the chosen file,
 *   and the search has its words and its hits; the file's text follows at the place it was read, and
 *   no row in view moves by a tenth of a pixel.
 * - Text typed into a file and not saved is in the editor, and nothing is said.
 * - The other conversation's panel never shows a file of the one left, nor the other way round.
 * The same when one was at the App Center in between, where the conversation is kept.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { paintedFrames } from "./painted-frames.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
test.use({ viewport: { width: 1440, height: 860 }, locale: "en-US" });
test.beforeEach(({ page }) => page.addInitScript(paintedFrames));

async function setUp(page, name, titles) {
  await provisionAndLogin(page.request, `${name}${process.pid}`, "password123");
  await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [
        { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  const ids = {};
  for (const title of titles) {
    const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
      data: MODEL,
    });
    expect(made.ok(), await made.text()).toBeTruthy();
    ids[title] = (await made.json()).session.sessionId;
    await page.request.patch(`${BASE}/api/sessions/${ids[title]}`, { data: { title } });
  }
  return ids;
}

const content = (id, path) =>
  `${BASE}/api/sessions/${id}/files/content?path=${encodeURIComponent(path)}`;
async function write(page, id, path, text) {
  const sent = await page.request.put(content(id, path), {
    data: { dataBase64: Buffer.from(text).toString("base64") },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
}
const pane = (page, id) => page.locator(`[data-workspace-page="chat:${id}"][data-pane]`);
const row = (page, id, path) => pane(page, id).locator(`[data-tree-path="${path}"]`);
async function openPanel(page, id) {
  await pane(page, id).getByTestId("dock-toggle-right").click();
  await pane(page, id).getByTestId("dock-pick-workspace").click();
}
const chat = (page, id) => page.locator(`[data-slot=sidebar] [data-session-id="${id}"]`).first();

/** Reads, at each paint, what the Files panel of each conversation on screen shows. */
const watchPanels = (page) =>
  page.evaluate(() => {
    const frames = [];
    const stop = window.__painted(() => {
      const frame = {};
      for (const slot of document.querySelectorAll('[data-workspace-page^="chat:"][data-pane]')) {
        const list = slot.querySelector("[data-tree-scroll]");
        const panel = list?.closest("[data-dock-panel]");
        if (!panel?.checkVisibility({ visibilityProperty: true })) continue;
        // Laid out behind the page that still stands: nobody sees it.
        if (getComputedStyle(slot).opacity === "0") continue;
        let clear = 1;
        for (let el = list; el && el !== panel; el = el.parentElement)
          clear *= Number(getComputedStyle(el).opacity);
        const source = panel.querySelector('[data-slot="source-code"], h2');
        let box = source;
        while (box && box !== panel && box.scrollHeight <= box.clientHeight)
          box = box.parentElement;
        const head = panel.querySelector('[class*="files-bar"]');
        const names = [...list.querySelectorAll("[data-tree-path]")];
        const { top } = list.getBoundingClientRect();
        const topOf = (el) => Math.round((el.getBoundingClientRect().top - top) * 10) / 10;
        // The line under the list takes some of its height when it comes: that far down nothing counts.
        const inView = (el) => {
          const row = el.getBoundingClientRect();
          return row.bottom > top && row.top < top + 600;
        };
        frame[slot.dataset.workspacePage.slice(5)] = {
          head: head && [
            head.textContent,
            ...[...head.querySelectorAll("button")].map(
              (el) =>
                `${el.getAttribute("aria-label")} at ${Math.round(el.getBoundingClientRect().x)}` +
                (el.matches(":disabled, [data-disabled], [aria-disabled=true]") ? ", off" : ""),
            ),
          ],
          rows: names.filter((el) => inView(el)).map((el) => `${el.dataset.treePath} ${topOf(el)}`),
          // Room kept for rows that are drawn later must be out of view.
          blank: [...list.querySelectorAll('li[role="none"]')].filter(inView).length,
          all: names.length,
          length: list.querySelector('[role="tree"]')?.offsetHeight,
          top: Math.round(list.scrollTop),
          search: panel.querySelector("input")?.value ?? null,
          text: (source?.querySelector(".line") ?? source)?.textContent ?? null,
          at: source ? Math.round(box.scrollTop) : null,
          editing: panel.querySelector("textarea")?.value ?? null,
          busy: panel.querySelectorAll('[data-slot="skeleton"], [data-slot="spinner"], [aria-busy]')
            .length,
          said: list.parentElement.nextElementSibling?.textContent ?? null,
          clear: Math.round(clear * 100) / 100,
        };
      }
      frames.push(frame);
    });
    window.__frames = () => {
      stop();
      return frames;
    };
  });
/** What the panel of `id` showed from its first frame on, each state once. */
async function statesOf(page, id) {
  const frames = await page.evaluate(() => window.__frames());
  const states = frames.flatMap((frame) => (frame[id] ? [JSON.stringify(frame[id])] : []));
  return states.filter((state, i) => state !== states[i - 1]).map((state) => JSON.parse(state));
}

/**
 * Every state is `left`, but for what follows the page: the open file, at its place, and the rows
 * out of view, whose room is there. Neither goes away again.
 */
function expectWhole(states, left, how) {
  const file = states.findIndex((state) => state.text !== null || state.editing !== null);
  const all = states.findIndex((state) => state.all === left.all);
  expect(Math.min(file, all), `${how}: all of it is there`).toBeGreaterThan(-1);
  expect(states, how).toEqual(
    states.map((state, i) => ({
      ...left,
      ...(i < file && { text: null, at: null, editing: null }),
      ...(i < all && { all: state.all }),
    })),
  );
}

/** Whole from the first frame; under the list, once the answer takes its time, "Loading…". */
async function expectBack(page, id, left, how) {
  await expect(pane(page, id).getByText(/^Loading/)).toBeVisible();
  await page.waitForTimeout(200);
  const states = await statesOf(page, id);
  expect(states[0].said, how).toBeNull();
  expect(states.at(-1).said, how).toMatch(/^Loading/);
  expectWhole(
    states.map((state) => ({ ...state, said: null })),
    left,
    how,
  );
}

/** Both conversations with files of their own, the panel of the first arranged. */
async function arranged(page, name) {
  const { files, other } = await setUp(page, name, ["files", "other"]);
  for (let i = 10; i < 50; i += 1) await write(page, files, `src/part-${i}.txt`, `part ${i}\n`);
  await write(page, files, "src/part-40.txt", `part 40\n${"a line of it\n".repeat(200)}`);
  await write(page, files, "docs/plan.txt", "the plan\n");
  await write(page, files, "notes.txt", "the notes\n");
  await write(page, other, "elsewhere.txt", "of the other one\n");
  const socket = await watchSocket(page);
  let held = null;
  const wait = () => held?.promise ?? Promise.resolve();
  socket.answerLate((call) => /\/files/.test(call.path), wait);
  await page.route(/\/api\/sessions\/[^/]+\/files/, async (route) => {
    await wait();
    await route.continue();
  });

  await page.goto(`${BASE}/chat/${other}`);
  await openPanel(page, other);
  await expect(row(page, other, "elsewhere.txt")).toBeVisible();
  await chat(page, files).click();
  await openPanel(page, files);
  await row(page, files, "docs").click();
  await row(page, files, "src").click();
  await row(page, files, "src/part-40.txt").click();
  await expect(pane(page, files).locator('[data-slot="source-code"]')).toContainText("part 40");
  await pane(page, files)
    .locator("[data-tree-scroll]")
    .evaluate((list) => (list.scrollTop = 300));
  await pane(page, files)
    .locator('[data-slot="source-code"]')
    .evaluate((box) => {
      while (box.scrollHeight <= box.clientHeight) box = box.parentElement;
      box.scrollTop = 600;
    });
  await page.waitForTimeout(400);
  const state = async () => {
    await watchPanels(page);
    await page.waitForTimeout(200);
    return (await statesOf(page, files)).at(-1);
  };
  /** Holds back what the server answers about files, until it is let go. */
  const slow = (on) => {
    held?.resolve();
    held = on ? Promise.withResolvers() : null;
  };
  /** Has the server fail at what is asked about the files of the first; answers what ends it. */
  const failing = async () => {
    const error = { error: { code: "internal", message: "The server hit an internal error" } };
    const end = ["GET", "POST"].map((method) =>
      socket.answer(method, new RegExp(`/sessions/${files}/files`), { status: 500, body: error }),
    );
    const at = new RegExp(`/api/sessions/${files}/files`);
    await page.route(at, (route) => route.fulfill({ status: 500, json: error }));
    return async () => {
      for (const stop of end) stop();
      await page.unroute(at);
    };
  };
  return { files, other, state, slow, failing };
}

/** Leaves the conversation by `go`, lets `meanwhile` happen, and comes back by the Back button. */
async function backFrom(page, go, slow, meanwhile = async () => {}) {
  await go();
  await page.waitForTimeout(900);
  await meanwhile();
  slow(true);
  await watchPanels(page);
  await page.goBack();
}

test("the Files panel is as it was left when one comes back to its conversation", async ({
  page,
}) => {
  test.setTimeout(150_000);
  const { files, other, state, slow } = await arranged(page, "filesback");
  const left = await state();
  expect(left).toMatchObject({ text: "part 40", at: 600, busy: 0, clear: 1, top: 300 });
  expect(left.head[0]).toContain("part-40.txt");
  // Two open folders with what is in them, and the file beside them.
  expect(left.all).toBe(44);

  const toOther = async () => {
    await chat(page, other).click();
    await expect(row(page, other, "elsewhere.txt")).toBeVisible();
  };
  await backFrom(page, toOther, slow);
  await expectBack(page, files, left, "from another conversation");
  slow(false);
  await page.waitForTimeout(1500);
  expect(await state(), "and it stays so").toEqual(left);

  const toApps = async () => {
    await page.getByRole("link", { name: /^App Center/ }).click();
    await expect(page).toHaveURL(/\/apps$/);
  };
  await backFrom(page, toApps, slow);
  await expectBack(page, files, left, "from the App Center");
  slow(false);
  await page.waitForTimeout(1500);

  // The search and its hits.
  await pane(page, files).locator("[data-dock-panel] input").first().fill("part-3");
  await expect(row(page, files, "src/part-30.txt")).toBeVisible();
  await expect(row(page, files, "src/part-10.txt")).toHaveCount(0);
  await page.waitForTimeout(400);
  const searched = await state();
  expect(searched.search).toBe("part-3");
  await backFrom(page, toOther, slow);
  await expectBack(page, files, searched, "with a search");
});

test("text that is not saved is still in the editor", async ({ page }) => {
  test.setTimeout(150_000);
  const { files, other, slow } = await arranged(page, "filestyped");
  await pane(page, files).getByRole("button", { name: "Edit", exact: true }).click();
  const editor = pane(page, files).locator("[data-dock-panel] textarea");
  await editor.fill("my own words\n");
  await page.waitForTimeout(300);
  await backFrom(page, () => chat(page, other).click(), slow);
  await expect(editor).toHaveValue("my own words\n");
  await page.waitForTimeout(400);
  await expect(page.locator("[data-slot=toast]")).toHaveCount(0);
  // The words as they are on the disk never stood in their place.
  const typed = (await statesOf(page, files)).map(({ editing, text }) => editing ?? text);
  expect(typed.slice(typed[0] === null ? 1 : 0)).toEqual(
    typed.slice(typed[0] === null ? 1 : 0).map(() => "my own words\n"),
  );
});

test("neither conversation's panel shows a file of the other", async ({ page }) => {
  test.setTimeout(150_000);
  const { files, other, slow } = await arranged(page, "filesapart");
  slow(true);
  await watchPanels(page);
  await chat(page, other).click();
  await page.waitForTimeout(900);
  const there = await statesOf(page, other);
  expect(there.length).toBeGreaterThan(0);
  const names = ({ rows }) => rows.map((row) => row.split(" ")[0]);
  for (const state of there) {
    expect(names(state)).toEqual(["elsewhere.txt"]);
    expect([state.all, state.text]).toEqual([1, null]);
  }
  await watchPanels(page);
  await chat(page, files).click();
  await page.waitForTimeout(900);
  const back = await statesOf(page, files);
  expect(names(back.at(-1))).toContain("src/part-30.txt");
  for (const state of back) expect(names(state)).not.toContain("elsewhere.txt");
});
