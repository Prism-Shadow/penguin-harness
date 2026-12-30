/**
 * The find bar, end to end in the real app.
 *
 * - Ctrl+F (`find.open`) scopes the search to the area the focus is inside, falling back to the
 *   conversation; typing counts without moving the page, the first Enter shows the selected hit
 *   and the second travels; `Aa` matches case; other global shortcuts keep working while the bar
 *   is open; Escape closes the bar and its paint, which is a CSS highlight rather than rewritten
 *   DOM.
 * - Ctrl+Shift+F (`find.all`) searches every area on screen and lists the hits by area, and the
 *   scope button narrows back to the area the focus was in.
 * - A match inside a collapsed work group is found: the groups of the searched area open while
 *   the query stands (their steps' rows, not each step's own output), a search of another area
 *   leaves them closed, and closing the bar folds them back.
 * - With earlier turns not loaded, "load and keep searching" backfills them and lands on the
 *   nearest hit above the one the reader was on, not on the first hit of the conversation.
 *
 * - The bar stands in the conversation's header, off its title and buttons: beside them, or on a
 *   line under them in a narrow window. Neither the buttons nor the text being read move for it.
 *   The notice about the initial password, which every account here has, lies over none of it.
 * - A run that waits for approval says so beside the open bar at every width, the empty field shows
 *   its whole hint, and under a finger the bar's buttons are 40px.
 * - The query stays readable at every width, also beside an open panel, and its field keeps its place
 *   and size while the hits are counted. In a short bar match case and the scope are in its menu.
 *
 * The replies come from mock-llm.mjs: the "find marker test" branch writes `findmarker` four
 * times across two paragraphs (a token nothing else in the app writes, so counts are exact), and
 * any other first message takes the default path, a work group with one exec_command step.
 *
 * Standalone spec: shares one server with the other specs, so it registers its own user (which
 * auto-provisions a default Project).
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { writtenOut } from "./shell-pages.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "finduser";
const P = "password123";
/** What mock-llm.mjs answers the title request with; the sidebar row the search is scoped to. */
const TITLE = "Configure Tailwind theme";
const HITS = 4;
/** Every default-path reply ends its first paragraph with this. */
const REPLY = "Command finished";

/** Points the user's Project at the mock LLM; returns a factory for fresh sessions in it. */
async function setup(page, userId = U) {
  await provisionAndLogin(page.request, userId, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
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
  return async (approvalMode = "allow-all") => {
    const sess = await (
      await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
        data: { provider: "custom", modelId: "claude-4-8", approvalMode },
      })
    ).json();
    return sess.session.sessionId;
  };
}

/** Wide enough for every button of the bar on its row, beside the open sidebar: none is in the menu. */
const ROW_HOLDS_ALL = { width: 1440, height: 800 };

/** The conversation's row in the sidebar's list. */
const sessionRow = (page) =>
  page
    .locator('[data-find-region="sessions"]')
    .getByRole("button")
    .filter({ hasText: TITLE })
    .first();

/** The page with its sidebar folded to the icons, which stay in view. */
const foldedSidebar = (page) => page.locator('.ui-shell[data-sidebar="collapsed"]');

/** Sends a message and waits for its finished default-path reply (a long page unmounts old turns). */
const sender = (page, ta) => async (text) => {
  await ta.click();
  await ta.fill(text);
  await page.keyboard.press("Enter");
  await page.waitForFunction(
    ([sent, reply]) => {
      const page = document.querySelector("main").innerText;
      const at = page.lastIndexOf(sent);
      return at >= 0 && page.indexOf(reply, at) >= 0;
    },
    [text, REPLY],
    { timeout: 60_000 },
  );
};

test("Ctrl+F scopes to the focused area, Ctrl+Shift+F searches them all", async ({ page }) => {
  const newSession = await setup(page);
  await page.setViewportSize(ROW_HOLDS_ALL);
  await page.goto(`${BASE}/chat/${await newSession()}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  await ta.fill("find marker test");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.getByText("A second paragraph also says findmarker.")).toBeVisible({
    timeout: 30_000,
  });

  const bar = page.getByRole("search");
  const input = bar.locator("input");
  await expect(bar).toHaveCount(0);

  // --- Ctrl+F: the focus is in the composer, which is in no region at all, so the conversation is
  //     the fallback. Typing counts but does not move the page. ---
  await page.keyboard.press("ControlOrMeta+f");
  await expect(bar).toBeVisible();
  await input.fill("findmarker");
  await expect(bar.getByText(`1/${HITS}`, { exact: true })).toBeVisible();

  // The hits are registered as CSS highlights — the DOM the markdown rendered is untouched.
  const highlights = await page.evaluate(() => Array.from(CSS.highlights.keys()));
  expect(highlights).toContain("pk-find");
  expect(highlights).toContain("pk-find-current");
  // The colours are the root's and reach the text by inheritance: a hit is painted, and the current
  // one stronger than the rest.
  const washes = await page.evaluate(() =>
    ["pk-find", "pk-find-current", "pk-find-unstyled"].map((name) => {
      const hit = [...(CSS.highlights.get(name) ?? CSS.highlights.get("pk-find"))][0];
      const text = hit.startContainer.parentElement;
      return getComputedStyle(text, `::highlight(${name})`).backgroundColor;
    }),
  );
  expect(new Set(washes).size).toBe(3);

  // Enter travels only on the second press: the first shows the match that is already selected.
  await input.press("Enter");
  await expect(bar.getByText(`1/${HITS}`, { exact: true })).toBeVisible();
  await input.press("Enter");
  await expect(bar.getByText(`2/${HITS}`, { exact: true })).toBeVisible();
  await bar.getByRole("button", { name: "下一个" }).click();
  await expect(bar.getByText(`3/${HITS}`, { exact: true })).toBeVisible();
  await bar.getByRole("button", { name: "上一个" }).click();
  await expect(bar.getByText(`2/${HITS}`, { exact: true })).toBeVisible();

  // Match case: the reply is lowercase, so a capitalised query finds nothing until it is off.
  await bar.getByRole("button", { name: "区分大小写" }).click();
  await input.fill("Findmarker");
  await expect(bar.getByRole("status")).toHaveText("没有结果");
  await bar.getByRole("button", { name: "区分大小写" }).click();
  await expect(bar.getByText(`1/${HITS}`, { exact: true })).toBeVisible();

  // The bar is no Escape layer, so the other global shortcuts still run while it is open: the
  // sidebar folds away and comes back (Ctrl+B), from inside the query field.
  await expect(foldedSidebar(page)).toHaveCount(0);
  await input.press("ControlOrMeta+b");
  await expect(foldedSidebar(page)).toHaveCount(1);
  await input.press("ControlOrMeta+b");
  await expect(foldedSidebar(page)).toHaveCount(0);

  // Escape closes it, and the paint goes with it.
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  expect(await page.evaluate(() => Array.from(CSS.highlights.keys()))).not.toContain("pk-find");

  // --- Ctrl+Shift+F: every region at once, as a list. ---
  await page.keyboard.press("ControlOrMeta+Shift+f");
  await expect(bar).toBeVisible();
  await input.fill("findmarker");
  const rows = page.getByRole("option");
  await expect(rows).toHaveCount(HITS);
  // The hits stand under the region they are in, the conversation's first.
  await expect(page.getByRole("listbox").locator("[cmdk-group-heading]").first()).toHaveText(
    "对话",
  );
  // The scope button names the region Ctrl+F would have used, and narrowing goes back to it.
  await page.getByRole("button", { name: "仅在对话中" }).click();
  await expect(rows).toHaveCount(0);
  await expect(bar.getByText(`1/${HITS}`, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);

  // --- The focus decides the region. With it on a Session row in the sidebar the very same query
  //     stops matching: the reply is not in the sidebar. A click on the row would hand the keyboard
  //     to the message box. ---
  const row = sessionRow(page);
  await row.focus();
  await expect(row).toBeFocused();

  await page.keyboard.press("ControlOrMeta+f");
  await expect(bar).toBeVisible();
  await input.fill("findmarker");
  await expect(bar.getByRole("status")).toHaveText("没有结果");
  // Widening covers everything on screen again — and reports the scope it came from, which is the
  // Session list rather than the conversation.
  await page.getByRole("button", { name: "所有区域" }).click();
  await expect(page.getByRole("option")).toHaveCount(HITS);
  await expect(page.getByRole("button", { name: "仅在会话列表中" })).toBeVisible();
});

test("a match inside a collapsed work group is found, and the group folds back when the bar closes", async ({
  page,
}) => {
  const newSession = await setup(page);
  await page.goto(`${BASE}/chat/${await newSession()}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  await sender(page, ta)("list the workspace");

  // The settled tool group has folded itself away: its step's row is not on the page.
  const group = page.locator('[data-group-header][data-kind="tool"]');
  await expect(group).toHaveAttribute("aria-expanded", "false");
  const STEP = "执行命令";
  const step = page.getByText(STEP);
  await expect(step).toHaveCount(0);

  const bar = page.getByRole("search");
  const input = bar.locator("input");

  // A search of the conversation opens the group once the query settles, and the hit is counted.
  await ta.click();
  await page.keyboard.press("ControlOrMeta+f");
  await input.fill(STEP);
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await expect(bar.getByText("1/1", { exact: true })).toBeVisible();

  // The same query moved to the Session list folds the conversation's group back: only the
  // searched area opens its groups.
  const row = sessionRow(page);
  await row.focus();
  await expect(row).toBeFocused();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(bar.getByRole("status")).toHaveText("没有结果");
  await expect(group).toHaveAttribute("aria-expanded", "false");

  // Back in the conversation it opens again, and closing the bar folds it: the reader never
  // opened it.
  await ta.click();
  await page.keyboard.press("ControlOrMeta+f");
  await expect(group).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Escape");
  await expect(bar).toHaveCount(0);
  await expect(group).toHaveAttribute("aria-expanded", "false");
  await expect(step).toHaveCount(0);
});

test("transcript find searches folded compact details and restores the closed group", async ({
  page,
}) => {
  const newSession = await setup(page, "findcompact");
  const prefs = await page.request.put(`${BASE}/api/me/prefs`, {
    data: { activityDisplayMode: "compact" },
  });
  expect(prefs.ok()).toBe(true);
  await page.goto(`${BASE}/chat/${await newSession()}`);
  const input = page.getByPlaceholder(/输入消息/);
  await input.fill("activity pages test");
  await input.press("Enter");
  await expect(page.getByText("Both tools finished.", { exact: true })).toBeVisible();
  const group = page.locator('[data-slot="activity-card"][data-step-view]');
  const count = group.locator("[data-step-count]").first();
  await expect(count).toHaveText("2 步");
  await input.focus();
  await page.keyboard.press("ControlOrMeta+f");
  const bar = page.getByRole("search");
  await bar.locator("input").fill("I will check the first entry");
  await expect(group).toHaveAttribute("data-step-view", "find");
  await expect(group.getByText("I will check the first entry.", { exact: true })).toBeVisible();
  await expect(bar.getByText("1/1", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(count).toHaveText("2 步");
  await expect(group).toHaveAttribute("data-step-view", "compact");
  await expect(group.locator("[data-depth]")).toHaveCount(0);
});

test("load and keep searching backfills earlier turns and lands on the nearest hit above", async ({
  page,
}) => {
  // A conversation opens on its latest 20 turns: 22 sequential exchanges leave the first two out
  // of the loaded window. Only the first takes the mock's tool path; the rest are one-round
  // text replies.
  test.setTimeout(240_000);
  const newSession = await setup(page);
  await page.setViewportSize(ROW_HOLDS_ALL);
  const sessionId = await newSession();
  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  const send = sender(page, ta);
  await send("zebracorn one");
  await send("zebracorn two");
  await send("zebracorn three");
  for (let n = 4; n <= 22; n++) await send(`filler question ${n}`);

  // Reloaded, the conversation holds turns 3 to 22 and opens at the bottom.
  await page.reload();
  await expect(page.getByText("filler question 22")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("zebracorn one")).toHaveCount(0);

  const bar = page.getByRole("search");
  const input = bar.locator("input");
  await page.keyboard.press("ControlOrMeta+f");
  await input.fill("zebracorn");
  await expect(bar.getByText("1/1", { exact: true })).toBeVisible();
  // It stands beside the field, not in it.
  const more = page.getByRole("button", { name: "加载并继续搜索" });
  await expect(more).toBeVisible();

  // The backfill brings turns 1 and 2. The reader was on turn 3's hit, so the search goes on to
  // the nearest one above it (turn 2), not to the top of the conversation.
  await more.click();
  await expect(bar.getByText("2/3", { exact: true })).toBeVisible();
  await expect(page.getByText("zebracorn two")).toBeInViewport();
  await expect(more).toHaveCount(0);
});

test("the sidebar shortcut works while composing and leaves rich-text formatting to its editor", async ({
  page,
}) => {
  const makeSession = await setup(page);
  await page.goto(`${BASE}/chat/${await makeSession()}`);
  const composer = page.getByPlaceholder(/输入消息/);
  const folded = foldedSidebar(page);
  await composer.fill("Keep this draft.");
  await composer.press("ControlOrMeta+b");
  await expect(folded).toHaveCount(1);
  await expect(composer).toHaveValue("Keep this draft.");
  await composer.press("ControlOrMeta+b");
  await expect(folded).toHaveCount(0);

  const editor = page.locator("[data-shortcut-test-editor]");
  await page.evaluate(() => {
    const element = document.createElement("div");
    element.contentEditable = "true";
    element.setAttribute("data-shortcut-test-editor", "");
    document.body.append(element);
    element.focus();
  });
  await editor.press("ControlOrMeta+b");
  await expect(folded).toHaveCount(0);
  await page.keyboard.type("Bold");
  await expect(editor.locator("b,strong")).toHaveText("Bold");
});

test("the bar stands in the header at every width, and nothing moves for it", async ({ page }) => {
  const newSession = await setup(page, "findplace");
  await page.goto(`${BASE}/chat/${await newSession()}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  const send = sender(page, ta);
  for (let n = 1; n <= 6; n++) await send(`place question ${n}`);
  await expect(page.locator("[data-shell-notices] [data-banner]")).toBeVisible();
  const bar = page.getByRole("search");
  const DOCK = '[data-testid="dock"][data-position="bottom"][data-open="true"]';
  /**
   * Where the header's controls and the rows on screen are, and what the bar lies over, once a
   * frame has been drawn: the page puts the text back in its place just before that.
   */
  const read = () =>
    page.evaluate(async () => {
      await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
      const header = document.querySelector("[data-session-toolbar]");
      const region = document.querySelector('[data-find-region="conversation"]');
      const edge = region.getBoundingClientRect();
      const box = (el) => el.getBoundingClientRect();
      const buttons = [...header.querySelectorAll('[data-slot="chat-header-actions"] button')];
      const rows = [...region.querySelectorAll("[data-stream-block]")];
      const find = document.querySelector('[role="search"]');
      const over = (el) => {
        const [a, b] = [box(find), box(el)];
        return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      };
      const middle = (el) => [
        (box(el).left + box(el).right) / 2,
        (box(el).top + box(el).bottom) / 2,
      ];
      return {
        buttons: buttons.map((el) => Math.round(box(el).top)),
        rows: rows.map((el) => box(el).bottom).filter((y) => y > edge.top + 100 && y < edge.bottom),
        seen: !find || find.contains(document.elementFromPoint(...middle(find))),
        covered: find ? [header.querySelector("h1"), ...buttons].filter(over).length : 0,
        line: Math.round(box(header).height),
        end: Math.round(edge.bottom),
      };
    });
  /** The widest a row has moved, among those on screen in both readings (matched from the last). */
  const moved = (a, b) => {
    const [x, y] = [[...a.rows].reverse(), [...b.rows].reverse()];
    return Math.max(0, ...x.slice(0, y.length).map((row, i) => Math.abs(row - y[i])));
  };
  await writtenOut(page);
  // With the bottom panel open too: its height is a share of the page, so it hears of the line.
  for (const at of [
    "1280",
    "1000",
    "820",
    "560",
    "390",
    "1000 with the panel",
    "390 with the panel",
  ]) {
    const width = parseInt(at, 10);
    const panel = at.endsWith("panel");
    if (panel && (await page.locator(DOCK).count()) === 0) {
      await page.setViewportSize({ width: 1280, height: 800 });
      await page.getByTestId("dock-toggle-bottom").first().click();
      await expect(page.locator(DOCK)).toBeVisible();
    }
    await page.setViewportSize({ width, height: 800 });
    for (const place of ["end", "middle", "top"]) {
      await page.locator('[data-find-region="conversation"]').evaluate((el, to) => {
        el.scrollTop = { end: el.scrollHeight, middle: el.scrollHeight / 2, top: 0 }[to];
      }, place);
      await page.waitForTimeout(500);
      const before = await read();
      await ta.focus();
      await page.keyboard.press("ControlOrMeta+f");
      await expect(bar).toBeVisible();
      const open = await read();
      expect.soft(open.covered, `${at} ${place}: covered`).toBe(0);
      expect.soft(open.seen, `${at} ${place}: nothing lies over the bar`).toBe(true);
      expect.soft(open.buttons, `${at} ${place}: buttons`).toEqual(before.buttons);
      expect.soft(moved(before, open), `${at} ${place}: opened`).toBeLessThanOrEqual(1);
      expect.soft(open.end, `${at} ${place}: the transcript's end`).toBe(before.end);
      if (width <= 820) expect.soft(open.line, `${at}: a second line`).toBeGreaterThan(before.line);
      await page.keyboard.press("Escape");
      await expect(bar).toHaveCount(0);
      const closed = await read();
      expect.soft(moved(before, closed), `${at} ${place}: closed`).toBeLessThanOrEqual(1);
      expect.soft(closed.line, `${at} ${place}: the header's height`).toBe(before.line);
    }
  }
});

test("an open bar goes back into the header after a visit to another page", async ({ page }) => {
  const newSession = await setup(page, "findreturn");
  await page.goto(`${BASE}/chat/${await newSession()}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();
  // With no message there is nothing to search, and the key is the browser's own.
  await sender(page, ta)("list the workspace");
  const bar = page.getByRole("search");
  const inHeader = page.locator('[data-session-toolbar] [role="search"]');
  await page.keyboard.press("ControlOrMeta+f");
  await expect(inHeader).toBeVisible();
  // Off the conversation the bar floats, wide enough to lie over the header's middle on the way back.
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.locator('[data-slot="sidebar"] a[href^="/agents"]').first().click();
  await expect(bar).toBeVisible();
  await expect(inHeader).toHaveCount(0);
  await page.goBack();
  await expect(inHeader).toBeVisible();
});

/** What is wrong with the open bar and the header around it at this width, in words. */
const crowded = () => {
  const header = document.querySelector("[data-session-toolbar]");
  const bar = header.querySelector('[role="search"]');
  const input = bar.querySelector("input");
  const box = (el) => el.getBoundingClientRect();
  const over = (a, b) =>
    a.left < b.right - 0.5 &&
    b.left < a.right - 0.5 &&
    a.top < b.bottom - 0.5 &&
    b.top < a.bottom - 0.5;
  const said = [];
  const state = header.querySelector(".ui-run");
  const mark = state?.querySelector("[data-slot=mark]");
  if (!mark || !mark.checkVisibility() || box(mark).width < 8) said.push("no run state");
  else if (over(box(state), box(bar))) said.push("the bar lies over the run state");
  else if (box(state).right > box(header).right) said.push("the run state is outside the header");
  const style = getComputedStyle(input);
  const pen = document.createElement("canvas").getContext("2d");
  pen.font = style.font;
  const room = input.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const cut = pen.measureText(input.placeholder).width - room;
  if (cut > 0.5) said.push(`the hint is cut by ${Math.ceil(cut)}px`);
  if (matchMedia("(pointer: coarse)").matches)
    for (const button of [...bar.querySelectorAll("button")].filter((b) => b.checkVisibility()))
      if (Math.min(box(button).width, box(button).height) < 39.5)
        said.push(`"${button.ariaLabel}" is ${box(button).width}px`);
  if (box(bar).right > box(header).right) said.push("the bar is outside the header");
  return said.length === 0 ? null : `${innerWidth}px: ${said.join(", ")}`;
};

for (const lang of ["zh", "en"]) {
  for (const textSize of ["m", "xl"]) {
    test(`beside the open bar the run state and the whole hint show at every width (${lang}, ${textSize})`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      const newSession = await setup(page, `findstate${lang}${textSize}`);
      await setAccountPrefs(page.request, { lang, textSize });
      await page.goto(`${BASE}/chat/${await newSession("always-ask")}`);
      const composer = page.locator('[data-slot="composer"] textarea, textarea').first();
      await composer.fill("Help me set up @theme");
      await page.keyboard.press("Enter");
      await expect(page.locator('.ui-run[data-state="waiting"]')).toBeVisible();
      await page.keyboard.press("ControlOrMeta+f");
      await expect(page.locator('[data-session-toolbar] [role="search"]')).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const sweep = async (from) => {
        const wrong = [];
        for (let width = 360; width <= from; width += 32) {
          await page.setViewportSize({ width, height: 800 });
          await page.waitForTimeout(150);
          const said = await page.evaluate(crowded);
          if (said !== null) wrong.push(said);
        }
        return wrong;
      };
      expect(await sweep(1512)).toEqual([]);
      const touch = await page.context().newCDPSession(page);
      await touch.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
      expect(await page.evaluate(() => matchMedia("(pointer: coarse)").matches)).toBe(true);
      expect(await sweep(840)).toEqual([]);
    });
  }
}

/** The field one types in: how much of it shows words, where it stands, and the header's height. */
const field = (page) =>
  page.locator('[data-session-toolbar] [role="search"] input').evaluate((el) => {
    const { paddingLeft, paddingRight } = getComputedStyle(el);
    const { left, top } = el.getBoundingClientRect();
    const words = el.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
    const header = el.closest("[data-session-toolbar]").getBoundingClientRect().height;
    return {
      words: Math.round(words),
      left: Math.round(left),
      top: Math.round(top),
      header: Math.round(header),
    };
  });

for (const [lang, textSize] of [
  ["en", "xl"],
  ["zh", "m"],
]) {
  test(`the query stays readable and in its place while its hits are counted (${lang}, ${textSize})`, async ({
    page,
  }) => {
    test.setTimeout(300_000);
    const newSession = await setup(page, `findfield${lang}${textSize}`);
    await setAccountPrefs(page.request, { lang, textSize });
    await page.goto(`${BASE}/chat/${await newSession()}`);
    const send = sender(page, page.locator('[data-slot="composer"] textarea').first());
    // Longer than the page keeps drawn, so "load and keep searching" is offered as well.
    for (let turn = 0; turn < 8; turn++) await send(`Turn ${turn} about the harbour`);
    await page.keyboard.press("ControlOrMeta+f");
    const input = page.locator('[data-session-toolbar] [role="search"] input');
    await expect(input).toBeFocused();
    await page.evaluate(() => document.fonts.ready);
    // The title is made from the first message, and the field stands beside it.
    await expect(page.locator("[data-pane] [data-session-toolbar] h1")).toHaveText(TITLE);
    /** The sidebar folds or opens with the window: the field once that is over. */
    const settled = async () => {
      let last;
      await expect
        .poll(
          async () => {
            const before = last;
            last = JSON.stringify(await field(page));
            return last === before;
          },
          { intervals: [250] },
        )
        .toBe(true);
    };
    for (const panel of [false, true]) {
      if (panel) {
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.getByTestId("dock-toggle-right").first().click();
        await expect(page.locator('[data-testid="dock"][data-position="right"]')).toBeVisible();
        await page.waitForTimeout(500);
      }
      for (const width of [1440, 1290, 1140, 990, 890, 820, 690, 540, 440, 390]) {
        await page.setViewportSize({ width, height: 900 });
        const at = `${width}px${panel ? ", the panel open" : ""}`;
        await input.fill("");
        await settled();
        const seen = {};
        for (const [name, words] of [
          ["empty", ""],
          ["no result", "nowhere to be found"],
          ["hits", "harbour"],
        ]) {
          await input.fill(words);
          await page.waitForTimeout(300);
          seen[name] = await field(page);
        }
        expect(seen["no result"], `${at}: the field once there is no result`).toEqual(seen.empty);
        expect(seen.hits, `${at}: the field once there are hits`).toEqual(seen.empty);
        expect(seen.hits.words, `${at}: room for the query`).toBeGreaterThanOrEqual(150);
      }
    }
  });
}

test("in a short bar match case and the scope are picked in its menu", async ({ page }) => {
  const newSession = await setup(page, "findmenu");
  await setAccountPrefs(page.request, { lang: "en", textSize: "m" });
  await page.setViewportSize({ width: 490, height: 800 });
  await page.goto(`${BASE}/chat/${await newSession()}`);
  await sender(page, page.locator('[data-slot="composer"] textarea').first())("The Harbour");
  await page.keyboard.press("ControlOrMeta+f");
  const bar = page.locator('[role="search"]');
  const input = bar.locator("input");
  await input.fill("the harbour");
  await expect(bar).toContainText(/\d+\/[1-9]/);
  await expect(bar.getByRole("button", { name: "Match case" })).toBeHidden();
  await bar.getByRole("button", { name: "Find options" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Match case" }).click();
  await expect(bar).toContainText("No results");
  await expect(input).toBeFocused();
  await bar.getByRole("button", { name: "Find options" }).click();
  await expect(page.getByRole("menuitemcheckbox", { name: "Match case" })).toBeChecked();
});

test("Enter on a button of the bar presses that button", async ({ page }) => {
  const newSession = await setup(page, "findenter");
  await setAccountPrefs(page.request, { lang: "en", textSize: "m" });
  await page.setViewportSize({ width: 490, height: 800 });
  await page.goto(`${BASE}/chat/${await newSession()}`);
  const box = page.locator('[data-slot="composer"] textarea').first();
  await box.fill("find marker test");
  await page.keyboard.press("Enter");
  await expect(page.getByText("A second paragraph also says findmarker.")).toBeVisible();
  const bar = page.locator('[role="search"]');
  for (const [keys, areas] of [
    ["ControlOrMeta+f", "one area"],
    ["ControlOrMeta+Shift+f", "all areas"],
  ]) {
    await page.keyboard.press(keys);
    await bar.locator("input").fill("findmarker");
    const status = bar.getByRole("status");
    await expect(status, areas).toHaveText(new RegExp(` of ${HITS}$`));
    const at = async () => Number.parseInt(await status.textContent(), 10);
    // The first step only shows the match it stands on.
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    const before = await at();
    await bar.getByRole("button", { name: "Next match" }).focus();
    await page.keyboard.press("Enter");
    await expect.poll(at, { message: `${areas}: the count goes on` }).toBe((before % HITS) + 1);
    await bar.getByRole("button", { name: "Find options" }).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("menuitemcheckbox", { name: "Match case" }), areas).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menuitemcheckbox", { name: "Match case" })).toHaveCount(0);
  }
});
