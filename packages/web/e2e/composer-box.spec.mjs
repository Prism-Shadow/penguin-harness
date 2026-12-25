/**
 * The message box in a conversation follows what is in it, and the transcript over it keeps its
 * place. Heights are read on every painted frame, behind the app's own observers.
 *
 * - A picture staged beside a file: the box takes its new height once, however long the picture
 *   is being made ready.
 * - However the box changes its height, nothing in it is drawn outside it on the way, and words
 *   that stay are on the screen in every frame.
 * - What stands over the box goes with its upper edge, in the same frames: the end of a transcript
 *   the whole way, the new chat's greeting half of it (it stands in the middle). A reader who
 *   scrolled up keeps their place.
 * - A queued message that comes, or is taken back, leaves the end of the answer in view in every
 *   frame, also when the next change comes while the list still glides.
 * - In a low window the "/" list scrolls in the room that is left: the text, Send and the row under
 *   the box stay in view at every height.
 * - A hint of the row under the box stands under the row, or above it where it needs more lines than
 *   there is room for, and never takes a press meant for the box. A name the row cut opens that one
 *   hint and no second one.
 * - The skills list opened from "+" has the keyboard at once, and picks by keys; a subagent's box has
 *   the same list on a button of its own.
 * - Text put in place of selected text: the transcript stays at its end. (A browser takes the
 *   selection out and lays the page out before it puts the new text in.)
 * - Expanded by its button: one movement up and one back down, the transcript under it unmoved and
 *   out of reach. The caret, undo and the staged files go through it. Escape folds it back, after
 *   an open list; so do sending and a search of the conversation. A reload keeps the text.
 * - Expanded, it keeps to its room with a text longer than that, however the text got there: Send,
 *   the row, the button that folds it back and the caret stay in view, and the text scrolls.
 * - A staged file or a mode taken off with its cross leaves the keyboard with the message, and so
 *   does Stop.
 * - A list opened with the mouse gives the keyboard back to the text, however it is closed; one
 *   opened with the keyboard gives it back to its button.
 * - `/agent` entered before the Agents have been read is not sent: it opens their list once they are.
 *   The Send button runs a command as Enter does.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MODEL = { provider: "custom", modelId: "claude-4-8" };
/** A picture wide enough to be made smaller off the page before it is shown. */
const picture = (page) =>
  page.evaluate(async () => {
    const canvas = new OffscreenCanvas(2400, 1350);
    const pen = canvas.getContext("2d");
    for (let x = 0; x < 2400; x += 40) {
      pen.fillStyle = `hsl(${x / 7} 60% 60%)`;
      pen.fillRect(x, 0, 40, 1350);
    }
    const bytes = new Uint8Array(
      await (await canvas.convertToBlob({ type: "image/png" })).arrayBuffer(),
    );
    return Array.from(bytes);
  });

test.use({ viewport: { width: 1080, height: 720 } });

async function conversation(
  page,
  words = "Some words to read here.\n".repeat(60),
  workspace = undefined,
) {
  await provisionAndLogin(page.request, "boxuser", "password123");
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const project = `${BASE}/api/projects/${projects[0].projectId}`;
  const put = await page.request.put(`${project}/models`, {
    data: {
      defaultModel: MODEL,
      models: [
        { ...MODEL, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 1_000_000 },
      ],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  const made = await page.request.post(`${project}/agents/default_agent/sessions`, {
    data: { ...MODEL, approvalMode: "allow-all", ...(workspace && { workspace }) },
  });
  expect(made.ok(), await made.text()).toBeTruthy();
  const id = (await made.json()).session.sessionId;
  const sent = await page.request.post(`${BASE}/api/sessions/${id}/tasks`, {
    data: { input: [{ type: "text", text: words }] },
  });
  expect(sent.ok(), await sent.text()).toBeTruthy();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`${BASE}/api/sessions/${id}`)).json()).session.status,
      // A run with a subagent goes through both Agents, one after the other.
      { timeout: 60_000 },
    )
    .toBe("idle");
  await page.goto(`${BASE}/chat/${id}`);
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await expect(text).toBeVisible();
  await expect.poll(() => fromEnd(page)).toBeLessThan(2);
  return text;
}

/** How far the transcript stands off its end (px); 0 when all of it fits, Infinity until it is drawn. */
const fromEnd = (page) =>
  page.evaluate(() => {
    const el = document.querySelector("[data-pane] [data-find-region=conversation]");
    if (!el?.querySelector("[data-stream-block]")) return Infinity;
    const scroller = [el, ...el.querySelectorAll("*")].find(
      (n) => n.scrollHeight > n.clientHeight + 100 && getComputedStyle(n).overflowY !== "visible",
    );
    return scroller ? scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop : 0;
  });

/** The box's height before `act` and on every painted frame until it is done, each value once. */
async function heights(page, act) {
  await page.evaluate(() => {
    const box = document.querySelector("[data-pane] .pk-prompt-input-group");
    // Read at once: `act` can change the box before the first frame is painted.
    const seen = (window.__heights = [box.offsetHeight]);
    const tick = () => {
      if (window.__heights !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        if (seen.at(-1) !== box.offsetHeight) seen.push(box.offsetHeight);
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  return page.evaluate(() => {
    const seen = window.__heights;
    window.__heights = null;
    return seen;
  });
}

test("a staged picture changes the box's height once", async ({ page }) => {
  await conversation(page);
  const buffer = Buffer.from(await picture(page));
  const seen = await heights(page, async () => {
    await page
      .locator("[data-pane] input[type=file]")
      .first()
      .setInputFiles([{ name: "a.png", mimeType: "image/png", buffer }]);
    await expect(page.locator('[data-pane] [data-slot="attachment-media"] img')).toBeVisible();
    await page.waitForTimeout(500);
  });
  expect(seen).toHaveLength(2);
  expect(await fromEnd(page)).toBeLessThan(2);
});

test("text put in place of a selection leaves the transcript at its end", async ({ page }) => {
  const text = await conversation(page);
  const long =
    "A question long enough that it does not fit the one line of a box this wide, not even nearly so";
  for (const [first, then] of [
    [long, "one\ntwo\nthree\nfour"],
    ["one\ntwo\nthree\nfour\nfive", "one"],
    ["one\ntwo\nthree", "four\nfive\nsix\nseven"],
  ]) {
    await text.fill(first);
    await expect.poll(() => fromEnd(page)).toBeLessThan(2);
    await text.selectText();
    await page.keyboard.insertText(then);
    await expect(text).toHaveValue(then);
    await page.waitForTimeout(400);
    expect(await fromEnd(page), `"${then}" over "${first}"`).toBeLessThan(2);
  }
});

test("after a list opened with the mouse, what is typed goes into the message", async ({
  page,
}) => {
  const text = await conversation(page);
  const name = page
    .locator('[data-pane] [data-slot="prompt-input-details"] button')
    .filter({ hasText: "claude-4-8" });
  const list = page.getByRole("dialog", { name: "选择模型" });
  const ways = {
    "a row pressed": () => list.locator("[data-model]").first().click(),
    "Enter on a row": () => page.keyboard.press("Enter"),
    Escape: () => page.keyboard.press("Escape"),
    "the name pressed again": () => name.click(),
  };
  for (const [way, close] of Object.entries(ways)) {
    await name.click();
    await expect(list, way).toBeVisible();
    await page.waitForTimeout(300);
    await close();
    await expect(list, way).toBeHidden();
    await expect(text, way).toBeFocused();
  }
  await page.keyboard.type("on");
  await expect(text).toHaveValue("on");

  await name.focus();
  await page.keyboard.press("Enter");
  await expect(list).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await expect(name).toBeFocused();
});

test("the + menu opened with the mouse has no entry lit, and with a key its first", async ({
  page,
}) => {
  await conversation(page);
  const plus = page.locator('[data-pane] .pk-prompt-input [aria-haspopup="menu"]').first();
  const menu = page.getByRole("menu");
  const lit = menu.locator("[data-highlighted]");
  await plus.click();
  await expect(menu).toBeVisible();
  await page.waitForTimeout(400);
  await expect(lit).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
  await plus.focus();
  await page.keyboard.press("Enter");
  await expect(menu).toBeVisible();
  await expect(lit).toHaveText("上传图片");
});

test("/agent entered before the Agents are there opens their list and is not sent", async ({
  page,
}) => {
  await conversation(page, "A short one.");
  let release;
  const released = new Promise((resolve) => (release = resolve));
  const socket = await watchSocket(page);
  socket.slowDown(async (call) => {
    if (/^\/api\/projects\/[^/]+\/agents(\?|$)/.test(call.path)) await released;
    return 0;
  });
  await page.reload();
  const text = page.locator('[data-pane] [data-slot="composer"] textarea');
  await text.click();
  await page.keyboard.type("/agent");
  await page.keyboard.press("Enter");
  await expect(
    page.locator('[data-pane] [data-slot="command-item"][aria-busy="true"]'),
  ).toHaveCount(1);
  await expect(text).toHaveValue("/agent");
  release();
  await expect(page.getByPlaceholder("搜索 Agent")).toBeFocused();
  await expect(text).toHaveValue("");
  // The Send button runs it too.
  await page.keyboard.press("Escape");
  await text.click();
  await page.keyboard.type("/agent");
  await page.locator("[data-pane]").getByRole("button", { name: "发送", exact: true }).click();
  await expect(page.getByPlaceholder("搜索 Agent")).toBeFocused();
  await expect(text).toHaveValue("");
  // One without a list leaves the keyboard in the text, though Send is off again.
  await page.keyboard.press("Escape");
  await text.click();
  await page.keyboard.type("/goal");
  await page.locator("[data-pane]").getByRole("button", { name: "发送", exact: true }).click();
  await expect(page.locator("[data-pane]").getByText("目标模式")).toBeVisible();
  await expect(text).toBeFocused();
  await expect(text).toHaveValue("");
  expect(socket.calls.filter((c) => c.method === "POST" && /\/tasks$/.test(c.path))).toEqual([]);
});

test("the row under the box shows once, with every word in its place", async ({ page }) => {
  test.setTimeout(180_000);
  await conversation(page);
  const here = page.url();
  // Each read answers at another time, so words that show as they come move their neighbours.
  const reads = [
    [/\/agents(\?|$)/, 900],
    [/\/models(\?|$)/, 400],
    [/\/chat-defaults/, 1300],
    [/\/agents\/[^/]+\/config/, 600],
  ];
  const socket = await watchSocket(page);
  socket.slowDown((call) => reads.find(([path]) => path.test(call.path))?.[1] ?? 0);
  await page.addInitScript(() => {
    window.__row = [];
    const look = () => {
      const row = document.querySelector('[data-pane] [data-slot="prompt-input-details"]');
      if (row?.offsetHeight) {
        const { top, height } = row.getBoundingClientRect();
        const shown = getComputedStyle(row).visibility === "visible";
        window.__row.push({
          room: `${Math.round(top)} ${Math.round(height)}`,
          items: shown
            ? [...row.children]
                .filter((el) => el.offsetWidth > 1)
                .map(
                  (el) =>
                    `${el.innerText.trim()} at ${Math.round(el.getBoundingClientRect().left)}`,
                )
                .join(" | ")
            : "",
        });
      }
      requestAnimationFrame(() => setTimeout(look));
    };
    look();
  });
  for (const [where, url] of [
    ["a conversation", here],
    ["a new chat", "/chat/new"],
  ]) {
    await page.goto(url);
    await expect(page.locator('[data-pane] [data-slot="prompt-input-details"]')).toContainText(
      "General Agent",
    );
    await page.waitForTimeout(2500);
    const seen = await page.evaluate(() => window.__row);
    const states = [...new Set(seen.map((s) => s.items).filter(Boolean))];
    expect(states, `${where}: ${states.join("\n")}`).toHaveLength(1);
    expect([...new Set(seen.map((s) => s.room))], `${where}: its room`).toHaveLength(1);
  }
});

/** The hint is whole in the window, under the item or above the box, and the words stay free. */
async function clearOfTheRow(hint, item, height, message) {
  await expect
    .poll(
      async () => {
        const at = await hint.boundingBox();
        const own = await item.boundingBox();
        const box = await item.page().locator("[data-pane] .pk-prompt-input-group").boundingBox();
        // The Agent's name has just arrived: its item, and the hint with it, is made anew.
        if (at === null || own === null) return "not there";
        if (at.y < 0 || at.y + at.height > height + 0.5) return "outside the window";
        if (at.y >= own.y + own.height - 6) return "under";
        return at.y + at.height <= box.y + 1 ? "above" : "over the text or the row";
      },
      { message },
    )
    .toMatch(/^(under|above)$/);
}

test("each queued message lifts the conversation as softly as the first", async ({ page }) => {
  test.setTimeout(120_000);
  const text = await conversation(page);
  await text.fill("slow text test");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "停止", exact: true })).toBeVisible();
  for (const words of ["the first one", "the second one", "the third one"]) {
    await text.fill(words);
    const steps = page.evaluate(async () => {
      const dock = document.querySelector('[data-pane] [data-slot="prompt-input-dock"]');
      const read = () => Math.round(dock.getBoundingClientRect().height);
      const heights = [read()];
      for (const until = performance.now() + 1500; performance.now() < until;) {
        await new Promise((r) => requestAnimationFrame(() => setTimeout(r)));
        if (read() !== heights.at(-1)) heights.push(read());
      }
      return heights;
    });
    await page.keyboard.press("Enter");
    const heights = await steps;
    expect(heights.length, `${words}: ${heights.join(" ")}`).toBeGreaterThan(3);
  }
});

test("queued messages come and are taken back while the answer's end stays in view", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const text = await conversation(page);
  const rows = page.locator("[data-pane] .pk-prompt-input-dock ul li");
  const takeBack = (n) => rows.nth(n).getByRole("button", { name: "撤回" }).click();
  await text.fill("slow text test");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "停止", exact: true })).toBeVisible();
  for (const words of ["the first one", "the second one", "the third one"]) {
    await text.fill(words);
    await page.keyboard.press("Enter");
    await expect(rows.filter({ hasText: words })).toBeVisible();
  }
  await page.waitForTimeout(400);
  // How far the end is from view on every painted frame, and whether the button that leads to it shows.
  await page.evaluate(() => {
    const view = document.querySelector("[data-pane] .pk-message-scroller-viewport");
    const seen = (window.__end = []);
    const tick = () => {
      if (window.__end !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        const button = document.querySelector("[data-pane] .pk-message-scroller-button");
        const shown = button?.checkVisibility({ opacityProperty: true, visibilityProperty: true });
        seen.push([Math.round(view.scrollHeight - view.clientHeight - view.scrollTop), !!shown]);
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await takeBack(0);
  await page.waitForTimeout(80);
  // The next change comes while the list still glides.
  await text.fill("one more");
  await page.keyboard.press("Enter");
  await page.waitForTimeout(600);
  await takeBack(1);
  await page.waitForTimeout(600);
  const seen = await page.evaluate(() => {
    const seen = window.__end;
    window.__end = null;
    return seen;
  });
  expect(seen.length).toBeGreaterThan(10);
  expect(Math.max(...seen.map(([off]) => off))).toBeLessThanOrEqual(1);
  expect(seen.filter(([, shown]) => shown)).toHaveLength(0);
});

/** Starts a run that waits for an answer: it keeps its queue, however long the rows take. */
async function held(page, text) {
  const session = `${BASE}/api/sessions/${new URL(page.url()).pathname.split("/").at(-1)}`;
  const asks = await page.request.patch(session, { data: { approvalMode: "always-ask" } });
  expect(asks.ok(), await asks.text()).toBeTruthy();
  await text.fill("files rewrite test echo held");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "允许" }).first()).toBeVisible();
  return session;
}

/** Ends it: a conversation that waits would show on the start page of the cases after this one. */
async function letGo(page, session) {
  const stopped = await page.request.post(`${session}/abort`);
  expect(stopped.ok(), await stopped.text()).toBeTruthy();
}

test("during a run a narrow box with the largest text still has a hint", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  for (const steerMode of ["steer", "followup", "interrupt"]) {
    const text = await conversation(page);
    await setAccountPrefs(page.request, { textSize: "xl", steerMode });
    await page.reload();
    const session = await held(page, text);
    await expect(text, steerMode).toHaveAttribute("placeholder", "输入消息");
    await letGo(page, session);
  }
  await setAccountPrefs(page.request, { textSize: "m", steerMode: "steer" });
});

test("a long queue scrolls, and the message box stays in the window", async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 640 });
  const text = await conversation(page);
  const list = page.locator("[data-pane] .pk-prompt-input-dock ul").first();
  const session = await held(page, text);
  for (let i = 1; i <= 12; i += 1) {
    await text.fill(`waiting ${i}.`);
    await page.keyboard.press("Enter");
    await expect(list.getByText(`waiting ${i}.`)).toBeInViewport();
    const box = await text.boundingBox();
    expect(box.y + box.height, `with ${i} rows`).toBeLessThanOrEqual(640);
  }
  const view = page.locator("[data-pane] .pk-message-scroller-viewport");
  expect((await view.boundingBox()).height).toBeGreaterThan(150);
  // Most of one more row says that there are others, once every row has glided to its place.
  const shown = () =>
    list.evaluate((el) => {
      const top = el.parentElement.getBoundingClientRect().top;
      const rows = [...el.children].map((li) => li.getBoundingClientRect());
      const first = rows.find((row) => row.bottom > top + 1);
      return Math.round(((first.bottom - top) / first.height) * 10) / 10;
    });
  await expect.poll(shown).toBe(0.7);
  await list.hover();
  await page.mouse.wheel(0, -2000);
  await expect(list.getByText("waiting 1.")).toBeInViewport();

  // A row reached by Tab stands clear of the fade at the list's edge, its focus ring included.
  await list.getByRole("button", { name: "撤回" }).nth(11).focus();
  for (let i = 0; i < 24; i += 1) {
    await page.keyboard.press("Shift+Tab");
    const room = await list.evaluate((el) => {
      const focused = document.activeElement;
      if (!el.contains(focused)) return 1000;
      const scroller = el.parentElement.getBoundingClientRect();
      const at = focused.getBoundingClientRect();
      return Math.min(at.top - scroller.top, scroller.bottom - at.bottom);
    });
    expect(room, `after ${i + 1} steps back`).toBeGreaterThanOrEqual(8);
  }
  await letGo(page, session);
});

test("steers and follow-ups share one limit, and only a new row moves the list", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1280, height: 520 });
  const text = await conversation(page);
  const session = await held(page, text);
  for (let i = 1; i <= 4; i += 1) {
    for (const [words, how] of [
      [`steer ${i}.`, "steerIfBusy"],
      [`later ${i}.`, "queueIfBusy"],
    ]) {
      const sent = await page.request.post(`${session}/tasks`, {
        data: { input: [{ type: "text", text: words }], [how]: true },
      });
      expect(sent.ok(), await sent.text()).toBeTruthy();
    }
  }
  const dock = page.locator("[data-pane] .pk-prompt-input-dock");
  const rows = dock.locator("ul li");
  const list = dock.locator("ul").first().locator("..");
  for (const [width, height] of [
    [1280, 520],
    [390, 560],
  ]) {
    await page.setViewportSize({ width, height });
    await expect(rows).toHaveCount(8);
    await page.waitForTimeout(500);
    const box = await text.boundingBox();
    expect(box.y + box.height, `${width}x${height}`).toBeLessThanOrEqual(height);
    const view = await page.locator("[data-pane] .pk-message-scroller-viewport").boundingBox();
    const { y } = await list.boundingBox();
    expect(y - view.y, `the conversation at ${width}x${height}`).toBeGreaterThan(40);
  }
  // The last row goes while the reader is at the list's top: the list stays there.
  await list.evaluate((el) => el.scrollTo(0, 0));
  const recall = rows.last().getByRole("button", { name: "撤回" });
  await recall.evaluate((el) => el.click());
  await expect(rows).toHaveCount(7);
  await page.waitForTimeout(400);
  expect(await list.evaluate((el) => el.scrollTop)).toBe(0);
  await letGo(page, session);
});

test("after a queued message is sent at once the view goes on with its answer", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const text = await conversation(page);
  const rows = page.locator("[data-pane] .pk-prompt-input-dock ul li");
  const toTheEnd = page.getByRole("button", { name: "回到最新消息" });
  for (let round = 0; round < 3; round += 1) {
    if (round > 0) {
      // Up and back to the end by hand: that is over as well.
      const view = await page.locator("[data-pane] .pk-message-scroller-viewport").boundingBox();
      await page.mouse.move(view.x + view.width / 2, view.y + 100);
      await page.mouse.wheel(0, -400);
      await expect(toTheEnd).toBeVisible();
      await page.mouse.wheel(0, 4000);
      await expect(toTheEnd).toHaveCount(0);
    }
    await text.fill("slow text test");
    await page.keyboard.press("Enter");
    await expect(page.getByRole("button", { name: "停止", exact: true })).toBeVisible();
    for (const words of [`first of ${round}`, `second of ${round}`]) {
      await text.fill(words);
      await page.keyboard.press("Enter");
      await expect(rows.filter({ hasText: words })).toBeVisible();
    }
    // What the reader did elsewhere before it, without leaving the end, is over as well.
    if (round === 0) {
      const toggle = page.getByTestId("dock-toggle-right").first();
      await toggle.click();
      await page.waitForTimeout(600);
      await toggle.click();
      await page.waitForTimeout(600);
    } else if (round === 1) {
      const list = page.getByRole("dialog", { name: "选择模型" });
      await page
        .locator('[data-pane] [data-slot="prompt-input-details"] button')
        .filter({ hasText: MODEL.modelId })
        .click();
      await expect(list).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(list).toBeHidden();
    }
    await rows.first().getByRole("button", { name: "打断" }).click();
    await expect(rows).toHaveCount(0);
    await expect(page.getByRole("button", { name: "停止", exact: true })).toHaveCount(0);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const view = document.querySelector("[data-pane] .pk-message-scroller-viewport");
          return Math.round(view.scrollHeight - view.clientHeight - view.scrollTop);
        }),
      )
      .toBeLessThanOrEqual(1);
    await expect(toTheEnd).toHaveCount(0);
  }
});

test('in a low window the "/" list scrolls, and the text and Send stay in view', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 844, height: 720 });
  const text = await conversation(page);
  await page.evaluate(() => document.fonts.ready);
  await text.focus();
  await page.keyboard.type("/");
  const list = page.locator('[data-pane] [data-slot="command-list"]');
  const row = page.locator('[data-pane] [data-slot="prompt-input-details"]');
  const send = page.locator("[data-pane]").getByRole("button", { name: "发送", exact: true });
  const room = page.locator('[data-pane] [data-slot="floating-ball"]');
  const ball = room.locator('[data-slot="floating-ball-wrapper"]');
  await expect(list).toBeVisible();
  // The Agent's skills are in it as well, and come after the commands.
  await expect(list.getByText("/agent-evaluation", { exact: true })).toBeAttached();
  const whole = (await list.boundingBox()).height;
  for (let height = 720; height >= 344; height -= 8) {
    await page.setViewportSize({ width: 844, height });
    const at = await Promise.all([list, text, send, row].map((el) => el.boundingBox()));
    for (const box of at)
      expect(box.y + box.height, `${height} px high`).toBeLessThanOrEqual(height + 0.5);
    expect(at[0].y, `the list, ${height} px high`).toBeGreaterThanOrEqual(0);
    expect(at[0].height, `the list, ${height} px high`).toBeGreaterThanOrEqual(72);
    // The round button keeps clear of the lines above and below it, or it isn't there.
    if (await ball.isVisible()) {
      const [area, it] = [await room.boundingBox(), await ball.boundingBox()];
      const above = it.y - area.y;
      const below = area.y + area.height - it.y - it.height;
      expect(Math.min(above, below), `the button, ${height} px high`).toBeGreaterThanOrEqual(7.5);
    }
  }
  // The conversation has no room left for the round button beside it: none of it shows, not a slice.
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(page.locator('[data-pane] [data-slot="floating-ball-wrapper"]')).toBeHidden();
  // The list follows the keys: round to the last command, and on down from the first.
  await page.keyboard.press("ArrowUp");
  const lit = list.locator('[data-slot="command-item"][data-selected="true"]');
  // The last row ends on a fraction of a pixel.
  const whollySeen = { ratio: 0.98 };
  await expect(lit).toBeInViewport(whollySeen);
  await page.keyboard.press("ArrowDown");
  for (let i = 0; i < 8; i += 1) {
    await expect(lit, `${i} down`).toBeInViewport(whollySeen);
    await page.keyboard.press("ArrowDown");
  }
  await page.setViewportSize({ width: 844, height: 720 });
  await expect
    .poll(async () => Math.round((await list.boundingBox()).height))
    .toBe(Math.round(whole));
});

test("a hint of the row stands under it, and a press beside it lands", async ({ page }) => {
  const text = await conversation(page);
  const row = page.locator('[data-pane] [data-slot="prompt-input-details"]');
  await expect(row).toBeVisible();
  const items = await row.locator(":scope > *").filter({ visible: true }).all();
  expect(items.length).toBeGreaterThan(4);
  const hint = page.locator('[data-slot="tooltip-content"]');
  for (const item of items) {
    await page.mouse.move(700, 200);
    await expect(hint).toHaveCount(0);
    await item.hover();
    await expect(hint).toBeVisible();
    const words = await hint.innerText();
    await clearOfTheRow(hint, item, 720, words);
  }
  // From the last one straight up to Send.
  await text.fill("on its way");
  await items.at(-1).hover();
  await expect(hint).toBeVisible();
  const send = await page
    .locator("[data-pane] .pk-prompt-input")
    .getByRole("button", { name: "发送" })
    .boundingBox();
  await page.mouse.move(send.x + send.width / 2, send.y + send.height / 2, { steps: 6 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(text).toHaveValue("");
});

test("a folder whose name is cut opens one hint, its whole path", async ({ page }) => {
  // A short way there: the whole path is one line of the window.
  const tmp = os.platform() === "win32" ? os.tmpdir() : "/tmp";
  const folder = path.join(
    fs.mkdtempSync(path.join(tmp, "e2e-hint-")),
    "the-quarterly-report-drafts-of-the-finance-team-and-their-sources",
  );
  fs.mkdirSync(folder);
  await page.setViewportSize({ width: 900, height: 720 });
  const text = await conversation(page, undefined, folder);
  const item = page.locator('[data-pane] [data-slot="prompt-input-details"] [data-shorten="5"]');
  expect(await item.locator(".truncate").evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(
    true,
  );
  const hint = page.locator('[data-slot="tooltip-content"]');
  await item.hover();
  await expect(hint).toBeVisible();
  // The app's own hint for clipped text comes half a second after the pointer.
  await page.waitForTimeout(900);
  await expect(hint).toHaveCount(1);
  await expect(hint).toHaveText(fs.realpathSync(folder));
  await clearOfTheRow(hint, item, 720, "at 900 px");
  // Where the path needs more lines than there is room for, it opens above the row.
  await page.mouse.move(700, 200);
  await expect(hint).toHaveCount(0);
  await page.setViewportSize({ width: 420, height: 720 });
  for (const lines of [1, 5, 12]) {
    await text.fill(Array.from({ length: lines }, () => "What is being written").join("\n"));
    await item.hover();
    await expect(hint).toBeVisible();
    await expect(hint).toHaveText(fs.realpathSync(folder));
    await clearOfTheRow(hint, item, 720, `at 420 px, ${lines} lines`);
    const at = await hint.boundingBox();
    expect(at.x).toBeGreaterThanOrEqual(8);
    expect(at.x + at.width).toBeLessThanOrEqual(420 - 8);
    await page.mouse.move(210, 120);
    await expect(hint).toHaveCount(0);
  }
});

/** The skills list, once it has been read, and the chips over the message that say which are picked. */
const skillsList = (page) => page.getByRole("dialog", { name: "技能" });
const skillRows = (page) => skillsList(page).getByRole("checkbox");
const chip = (box, name) => box.locator(".pk-prompt-input-header").getByText(name, { exact: true });

test("the skills list has the keyboard while it is open, and the message after it", async ({
  page,
}) => {
  const text = await conversation(page);
  const box = page.locator("[data-pane] .pk-prompt-input");
  const plus = box.getByRole("button", { name: "更多输入方式" });
  const search = skillsList(page).getByRole("searchbox", { name: "搜索技能" });

  await plus.click();
  await page.getByRole("menuitem", { name: "技能" }).click();
  await expect(search).toBeFocused();
  await expect(skillRows(page).nth(1)).toBeVisible();
  await page.waitForTimeout(500);
  await expect(search).toBeFocused();
  await page.keyboard.type("agent-e");
  await page.keyboard.press("Enter");
  await expect(chip(box, "agent-evaluation")).toBeVisible();
  // The first Escape empties the search, as in every search box; the next one closes the list.
  await page.keyboard.press("Escape");
  await expect(search).toHaveValue("");
  await expect(search).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(skillsList(page)).toBeHidden();
  await expect(text).toBeFocused();

  // By keys alone, down to the rows.
  await plus.focus();
  await page.keyboard.press("Enter");
  const entry = page.getByRole("menuitem", { name: "技能" });
  await expect(async () => {
    await page.keyboard.press("ArrowDown");
    await expect(entry).toBeFocused({ timeout: 300 });
  }).toPass();
  await page.keyboard.press("Enter");
  await expect(search).toBeFocused();
  await expect(skillRows(page).nth(1)).toBeVisible();
  await page.keyboard.type("agent-");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(chip(box, "agent-initialization")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(text).toBeFocused();

  // An entry that is a switch leaves the keyboard with the message too.
  await plus.click();
  await page.getByRole("menuitemcheckbox", { name: "目标模式" }).click();
  await expect(text).toBeFocused();
  await page.keyboard.type("reach it");
  await expect(text).toHaveValue("reach it");
});

test("a subagent's box offers its skills on a button of their own", async ({ page }) => {
  await conversation(page, "run a subagent");
  const row = page.getByRole("button", { name: /子会话/ }).first();
  await expect(async () => {
    const done = page.getByRole("button", { name: /运行完毕/ }).last();
    if (!(await row.isVisible()) && (await done.isVisible())) await done.click();
    await row.click({ timeout: 2000 });
  }).toPass({ timeout: 60_000 });

  const box = page.getByTestId("dock").locator(".pk-prompt-input").filter({ visible: true });
  const own = box.getByRole("button", { name: "技能" });
  await expect(own).toBeVisible();
  await expect(own).toBeEnabled({ timeout: 60_000 });
  await own.click();
  await expect(skillsList(page)).toBeVisible();
  await own.click();
  await expect(skillsList(page)).toBeHidden();
  await own.click();
  await expect(skillRows(page).nth(1)).toBeVisible();
  await page.keyboard.type("agent-e");
  await page.keyboard.press("Enter");
  await expect(chip(box, "agent-evaluation")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Escape");
  await expect(box.locator("textarea")).toBeFocused();
});

/** Every painted frame while `act` runs: the box's drawn top edge, the text's, the transcript's rows. */
async function frames(page, act) {
  await page.evaluate(() => {
    const form = document.querySelector("[data-pane] .pk-prompt-input");
    const box = form.querySelector(".pk-prompt-input-group");
    const text = form.querySelector("textarea");
    const surface = form.querySelector(".pk-prompt-input-surface");
    const row = document.querySelector("[data-pane] [data-stream-block]");
    const down = (el, pseudo) =>
      parseFloat(getComputedStyle(el, pseudo).translate.split(" ")[1] ?? 0) || 0;
    const seen = (window.__frames = []);
    const tick = () => {
      if (window.__frames !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        const frame = {
          top: Math.round(
            box.getBoundingClientRect().top +
              (form.hasAttribute("data-moving") ? down(surface, "::before") : 0),
          ),
          foot: Math.round(box.getBoundingClientRect().bottom),
          text: Math.round(text.getBoundingClientRect().top),
          row: Math.round(row.getBoundingClientRect().top),
        };
        if (JSON.stringify(frame) !== JSON.stringify(seen.at(-1))) seen.push(frame);
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const seen = window.__frames;
    window.__frames = null;
    return seen;
  });
}

/**
 * Every painted frame while `act` runs, by what is drawn: how far the text and the files over it
 * reach out of the drawn box (px), and whether the first line is inside the clips over it.
 */
async function drawn(page, act) {
  await page.evaluate(() => {
    const form = document.querySelector("[data-pane] .pk-prompt-input");
    const box = form.querySelector(".pk-prompt-input-group");
    const seen = (window.__drawn = []);
    const num = (v) => parseFloat(v) || 0;
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom };
    };
    // `inset(<top> <side> <bottom>)`: negative reaches out of the element.
    const clip = (el) => {
      const cut = getComputedStyle(el)
        .clipPath.match(/inset\(([^)]*)\)/)?.[1]
        .split(" ");
      const r = rect(el);
      return cut
        ? { top: r.top + num(cut[0]), bottom: r.bottom - num(cut[2] ?? cut[0]) }
        : { top: -Infinity, bottom: Infinity };
    };
    const tick = () => {
      if (window.__drawn !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        const surface = form.querySelector(".pk-prompt-input-surface");
        const travel = form.hasAttribute("data-moving")
          ? num(getComputedStyle(surface, "::before").translate.split(" ")[1])
          : 0;
        const edge = rect(box).top + travel;
        const foot = rect(box).bottom;
        const text = form.querySelector("textarea");
        const cs = getComputedStyle(text);
        const at = rect(text);
        const line = num(cs.lineHeight);
        const first = at.top + num(cs.borderTopWidth) + num(cs.paddingTop) - text.scrollTop;
        const outer = clip(form.querySelector(".pk-prompt-input-body"));
        const inner = clip(form.querySelector(".pk-prompt-input-body > div"));
        const cut = {
          top: Math.max(outer.top, inner.top, at.top),
          bottom: Math.min(outer.bottom, inner.bottom, at.bottom),
        };
        const lines = text.value ? text.value.split("\n").length : 1;
        const ink = [Math.max(first, cut.top), Math.min(first + lines * line, cut.bottom)];
        let out = ink[1] > ink[0] ? Math.max(edge - ink[0], ink[1] - foot) : 0;
        const head = form.querySelector(".pk-prompt-input-header");
        if (head?.offsetHeight) {
          const over = clip(head);
          for (const el of head.children) {
            const r = rect(el);
            const top = Math.max(r.top, over.top);
            if (Math.min(r.bottom, over.bottom) > top) out = Math.max(out, edge - top);
          }
        }
        const words = first + line * 0.25 >= cut.top - 1 && first + line * 0.75 <= cut.bottom + 1;
        seen.push({
          out: Math.round(out),
          words,
          moving: form.getAttribute("data-moving") ?? "",
          first: Math.round(first),
          edge: Math.round(edge),
        });
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await act();
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const seen = window.__drawn;
    window.__drawn = null;
    return seen;
  });
}

test("on the way to another height nothing is drawn outside the box, and words that stay are seen", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const text = await conversation(page);
  const expand = page.locator("[data-pane] .pk-prompt-input-expand");
  const attach = () =>
    page
      .locator("[data-pane] input[type=file]")
      .nth(1)
      .setInputFiles([{ name: "s1.log", mimeType: "text/plain", buffer: Buffer.alloc(900, "x") }]);
  const long = Array.from({ length: 14 }, (_, i) => `Line ${i + 1}`).join("\n");
  /** [what happens, the text before, the act, whether the first line stays on the screen] */
  const changes = [
    [
      "a second line",
      "Word",
      async () => {
        await page.keyboard.press("Shift+Enter");
        await page.keyboard.type("n");
      },
      true,
    ],
    [
      "back to one line",
      "Word\nn",
      async () => {
        await page.keyboard.press("Backspace");
        await page.keyboard.press("Backspace");
      },
      true,
    ],
    [
      "five lines over a word",
      "Word",
      async () => {
        await text.selectText();
        await page.keyboard.insertText("one\ntwo\nthree\nfour\nfive");
      },
      false,
    ],
    [
      "a letter over 14 lines",
      long,
      async () => {
        await text.selectText();
        await page.keyboard.type("x");
      },
      false,
    ],
    ["a file", "", attach, true],
    [
      "the file taken away",
      null,
      () => page.locator('[data-pane] [data-slot="attachment-action"]').click(),
      true,
    ],
    ["the list of commands", "", () => page.keyboard.type("/"), true],
    ["the list closed", null, () => page.keyboard.press("Escape"), true],
    ["expanded", long, () => expand.click(), false],
    ["folded back", null, () => page.keyboard.press("Escape"), false],
    ["sent", "Word\nn", () => page.keyboard.press("Enter"), false],
  ];
  for (const [what, before, act, stays] of changes) {
    if (before !== null) await text.fill(before);
    await text.focus();
    if (before !== null) await page.keyboard.press("ControlOrMeta+End");
    await page.waitForTimeout(700);
    const seen = await drawn(page, act);
    expect(
      seen.some((f) => f.moving),
      `${what}: the box travels`,
    ).toBe(true);
    expect(
      Math.max(...seen.map((f) => f.out)),
      `${what}: ${JSON.stringify(seen.filter((f) => f.out > 1).slice(0, 4))}`,
    ).toBeLessThanOrEqual(1);
    if (stays)
      expect(seen.filter((f) => !f.words).slice(0, 4), `${what}: the first line`).toEqual([]);
  }
});

/**
 * Every painted frame while `act` runs: the box's drawn upper edge, and where `mark` is drawn (the
 * lower edge of its last element).
 */
async function together(page, mark, act) {
  await page.evaluate((mark) => {
    const form = [...document.querySelectorAll(".pk-prompt-input")].find((f) => f.offsetWidth);
    const box = form.querySelector(".pk-prompt-input-group");
    const surface = form.querySelector(".pk-prompt-input-surface");
    const room = form.closest("[data-prompt-input-room]");
    const seen = (window.__together = []);
    const tick = () => {
      if (window.__together !== seen) return;
      const after = new ResizeObserver(() => {
        after.disconnect();
        const travel = form.hasAttribute("data-moving")
          ? parseFloat(getComputedStyle(surface, "::before").translate.split(" ")[1]) || 0
          : 0;
        const at = [...room.querySelectorAll(mark)].at(-1);
        seen.push({
          edge: box.getBoundingClientRect().top + travel,
          page: at.getBoundingClientRect().bottom,
        });
      });
      after.observe(document.documentElement);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }, mark);
  await page.waitForTimeout(100);
  await act();
  await page.waitForTimeout(700);
  return page.evaluate(() => {
    const seen = window.__together;
    window.__together = null;
    return seen;
  });
}

/** `share`: how much of the box's way the page goes. */
function goesAlong(seen, share, what) {
  const off = seen.map((f) => f.page - seen[0].page - (f.edge - seen[0].edge) * share);
  const worst = Math.max(...off.map(Math.abs));
  const shown = seen.map((f) => `${Math.round(f.edge)}/${Math.round(f.page)}`).join(" ");
  expect(worst, `${what}: ${shown}`).toBeLessThanOrEqual(3);
}

/** [what happens, the act]: the box grows and shrinks by each of them. */
const grownAndShrunk = (page, attachment) => [
  ["the list of commands", () => page.keyboard.type("/")],
  ["a shorter list", () => page.keyboard.type("go")],
  ["the list closed", () => page.keyboard.press("Escape")],
  [
    "no text",
    async () => {
      await page.keyboard.press("ControlOrMeta+a");
      await page.keyboard.press("Backspace");
    },
  ],
  [
    "a file",
    () =>
      page
        .locator("input[type=file]")
        .nth(1)
        .setInputFiles([
          { name: "s1.log", mimeType: "text/plain", buffer: Buffer.alloc(900, "x") },
        ]),
  ],
  ["the file taken away", () => attachment.click()],
  ["a second line", () => page.keyboard.press("Shift+Enter")],
  ["back to one line", () => page.keyboard.press("Backspace")],
  [
    "a list closed on its way up",
    async () => {
      await page.keyboard.type("/");
      await page.waitForTimeout(90);
      await page.keyboard.press("Backspace");
    },
  ],
];

test("the end of the transcript goes with the box, and a reader further up stays", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const text = await conversation(page);
  const cross = page.locator('[data-pane] [data-slot="attachment-action"]');
  await text.focus();
  await page.waitForTimeout(700);
  for (const [what, act] of grownAndShrunk(page, cross)) {
    const seen = await together(page, "[data-stream-block]", act);
    goesAlong(seen, 1, what);
  }
  // A line of the answer that is laid out in the frame the box grows in, before the transcript
  // has scrolled to it.
  for (const [what, typed] of [
    ["the list of commands", "/"],
    ["a second line", "\n"],
    ["a third line", "\n"],
  ]) {
    const seen = await together(page, "[data-stream-block]", () =>
      page.evaluate((typed) => {
        const line = document.createElement("div");
        line.style.height = "26px";
        [...document.querySelectorAll("[data-pane] [data-stream-block]")].at(-1).append(line);
        document.execCommand("insertText", false, typed);
      }, typed),
    );
    goesAlong(seen, 1, `${what}, as a line of the answer comes in`);
    if (typed === "/") await page.keyboard.press("Backspace");
    await page.waitForTimeout(500);
  }
  await text.fill("");
  await page.waitForTimeout(700);

  const view = page.locator('[data-pane] [data-slot="message-scroller-viewport"]');
  await view.hover();
  await page.mouse.wheel(0, -500);
  await page.waitForTimeout(900);
  await text.focus();
  for (const [what, act] of grownAndShrunk(page, cross)) {
    const seen = await together(page, "[data-stream-block]", act);
    goesAlong(seen, 0, `scrolled up, ${what}`);
  }
});

test("the new chat's greeting goes with the box", async ({ page }) => {
  test.setTimeout(240_000);
  // Room enough that the greeting stands in the middle however tall the box is.
  await page.setViewportSize({ width: 1080, height: 960 });
  await conversation(page);
  await page.goto(`${BASE}/chat/new`);
  const text = page.locator('[data-slot="composer"] textarea').filter({ visible: true });
  await text.fill("");
  await text.focus();
  await page.waitForTimeout(1500);
  const cross = page.locator('[data-slot="attachment-action"]').filter({ visible: true });
  for (const [what, act] of grownAndShrunk(page, cross)) {
    const seen = await together(page, '[data-slot="start"] [data-slot="title"]', act);
    goesAlong(seen, 0.5, `the new chat, ${what}`);
  }
});

/** One way only, and its end reached once. */
function oneMovement(values, up) {
  const wrong = values.filter(
    (v, i) => i > 0 && (up ? v > values[i - 1] + 1 : v < values[i - 1] - 1),
  );
  expect(wrong, values.join(" ")).toEqual([]);
}

/** The box's foot (`foot`) or the transcript (`row`) stands in one place. */
function still(seen, part) {
  const places = seen.map((f) => f[part]);
  expect(new Set(places).size, `${part}: ${places.join(" ")}`).toBe(1);
}

test("the expanded box: one movement each way, nothing under it moves, nothing typed is lost", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const text = await conversation(page);
  const form = page.locator("[data-pane] .pk-prompt-input");
  const expand = page.locator("[data-pane] .pk-prompt-input-expand");
  const caret = () =>
    text.evaluate((el) => [el.selectionStart, el.selectionEnd, document.activeElement === el]);
  await page
    .locator("[data-pane] input[type=file]")
    .nth(1)
    .setInputFiles([{ name: "s1.log", mimeType: "text/plain", buffer: Buffer.alloc(900, "x") }]);
  await text.fill("one two three");
  await page.keyboard.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.waitForTimeout(600);

  const grown = await frames(page, () => expand.click());
  await expect(form).toHaveAttribute("data-expanded", "");
  expect(await caret()).toEqual([1, 1, true]);
  oneMovement(
    grown.map((f) => f.top),
    true,
  );
  oneMovement(
    grown.map((f) => f.text),
    true,
  );
  still(grown, "foot");
  still(grown, "row");
  const room = await page.locator("[data-pane] [data-prompt-input-room]").boundingBox();
  const box = await page.locator("[data-pane] .pk-prompt-input-group").boundingBox();
  expect(box.height).toBeGreaterThan(room.height * 0.85);

  // Nothing under the box takes focus; what is around it does.
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press("Tab");
    const lost = await page.evaluate(() => {
      const at = document.activeElement;
      const room = document.querySelector("[data-pane] [data-prompt-input-room]");
      return room.contains(at) && !at.closest('[data-slot="prompt-input-dock"]')
        ? at.outerHTML.slice(0, 120)
        : null;
    });
    expect(lost).toBeNull();
  }
  await text.focus();

  // A "/" list opens under the text, which stays; Escape closes the list first, then the box.
  await page.keyboard.press("End");
  const before = await text.evaluate((el) => el.getBoundingClientRect().top);
  await page.keyboard.type(" /");
  await expect(page.locator('[data-pane] [data-slot="command"]')).toBeVisible();
  expect(await text.evaluate((el) => el.getBoundingClientRect().top)).toBe(before);
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-pane] [data-slot="command"]')).toBeHidden();
  await expect(form).toHaveAttribute("data-expanded", "");
  const shrunk = await frames(page, () => page.keyboard.press("Escape"));
  await expect(form).not.toHaveAttribute("data-expanded", "");
  oneMovement(
    shrunk.map((f) => f.top),
    false,
  );
  still(shrunk, "foot");
  still(shrunk, "row");
  await expect(text).toHaveValue("one two three /");
  await expect(page.getByText("s1.log")).toBeVisible();
  expect((await caret())[2]).toBe(true);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).not.toHaveValue("one two three /");

  // A search of the conversation folds it back.
  await expand.click();
  await expect(form).toHaveAttribute("data-expanded", "");
  await page.keyboard.press("ControlOrMeta+f");
  await page.keyboard.type("words");
  await expect(form).not.toHaveAttribute("data-expanded", "");
  await page.keyboard.press("Escape");

  // A reload keeps the text, and sending from the expanded box folds it back.
  await text.fill("Three things:\n1. one\n2. two\n3. three");
  await expand.click();
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(text).toHaveValue("Three things:\n1. one\n2. two\n3. three");
  await expand.click();
  await expect(form).toHaveAttribute("data-expanded", "");
  await text.focus();
  await page.keyboard.press("Enter");
  await expect(form).not.toHaveAttribute("data-expanded", "");
  await expect(text).toHaveValue("");
});

for (const where of ["a conversation", "a new chat"]) {
  test(`the expanded box keeps to its room with a text longer than it, in ${where}`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const words = await conversation(page, "Hello.");
    // The start page says above the box that a conversation waits.
    const waits = where === "a new chat" ? await held(page, words) : null;
    if (waits) {
      await page.goto(`${BASE}/chat/new`);
      await expect(page.locator('[data-slot="waiting"] button')).toBeVisible();
    }
    const composer = page.locator('[data-slot="composer"]').filter({ visible: true });
    const text = composer.locator("textarea");
    const expand = composer.locator(".pk-prompt-input-expand");
    await expect(text).toBeVisible();
    const lines = Array.from({ length: 60 }, (_, i) => `Line ${i + 1} of a long draft`).join("\n");

    /** Everything is in the window and can be pressed, and the text is what scrolls. */
    const keepsToItsRoom = async (how) => {
      await expect(composer.locator("[data-expanded]").first(), how).toBeAttached();
      await page.waitForTimeout(500);
      const seen = await composer.evaluate((el) => {
        const body = el.querySelector("textarea");
        const reach = (part) => {
          const r = part.getBoundingClientRect();
          return part.contains(
            document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2),
          );
        };
        const box = el.querySelector(".pk-prompt-input-group").getBoundingClientRect();
        const row = [...document.querySelectorAll('[data-slot="prompt-input-details"]')]
          .find((part) => part.checkVisibility())
          .getBoundingClientRect();
        return {
          send: reach(el.querySelector(".pk-prompt-input-submit")),
          fold: reach(el.querySelector(".pk-prompt-input-expand")),
          inWindow: box.top >= 0 && row.bottom <= window.innerHeight && box.bottom <= row.top + 1,
          scrolls: body.scrollHeight > body.clientHeight + 100,
          // The caret stands at the text's end in all of these.
          caretSeen: body.scrollHeight - body.clientHeight - body.scrollTop < 40,
        };
      });
      expect(seen, how).toEqual({
        send: true,
        fold: true,
        inWindow: true,
        scrolls: true,
        caretSeen: true,
      });
    };

    await text.click();
    await page.keyboard.insertText(lines);
    await expand.click();
    await keepsToItsRoom("a long draft, expanded");
    await page.keyboard.press("Escape");
    await text.fill("");

    await expand.click();
    await page.keyboard.insertText(lines);
    await keepsToItsRoom("put in at once");
    await text.fill("");

    for (let i = 0; i < 40; i += 1) {
      await page.keyboard.type("on");
      await page.keyboard.press("Shift+Enter");
    }
    await keepsToItsRoom("typed");
    if (waits) await letGo(page, waits);

    const file = (name) => ({ name, mimeType: "text/plain", buffer: Buffer.alloc(900, "x") });
    await page
      .locator("input[type=file]")
      .nth(1)
      .setInputFiles([file("s1.log"), file("s2.log")]);
    await expect(composer.getByText("s2.log")).toBeVisible();
    await keepsToItsRoom("with files");
  });
}

test("a cross and Stop leave the keyboard with the message", async ({ page }) => {
  const text = await conversation(page, "Hello.");
  const box = page.locator("[data-pane] .pk-prompt-input");
  await page
    .locator("[data-pane] input[type=file]")
    .nth(1)
    .setInputFiles([{ name: "s1.log", mimeType: "text/plain", buffer: Buffer.alloc(900, "x") }]);
  await expect(box.getByText("s1.log")).toBeVisible();
  await box.locator('[data-slot="attachment"] button').last().click();
  await expect(box.getByText("s1.log")).toBeHidden();
  await expect(text).toBeFocused();

  await page
    .locator('[data-pane] [data-slot="composer"] button[aria-haspopup="menu"]')
    .first()
    .click();
  await page.getByRole("menuitemcheckbox", { name: /goal|目标/i }).click();
  const chip = box.locator(".pk-badge").filter({ hasText: /goal|目标/i });
  await expect(chip).toBeVisible();
  // The budget in the chip is a button with words, not one of the chip's round ones.
  const budget = await chip.getByRole("button").first().locator("span").boundingBox();
  expect(budget.width).toBeGreaterThan(40);
  await page.keyboard.press("Escape");
  await chip.getByRole("button").last().click();
  await expect(chip).toBeHidden();
  await expect(text).toBeFocused();

  // Stop turns into Send, which has nothing to send.
  await page.keyboard.type("slow text test");
  await page.keyboard.press("Enter");
  const stop = box.locator(".pk-prompt-input-submit svg.fill-current");
  await expect(stop).toBeVisible();
  await stop.click();
  await expect(stop).toBeHidden();
  await expect(text).toBeFocused();
});
