/**
 * Layout regressions:
 * - the English draft page must not overflow horizontally on desktop (1280) or mobile (390)
 *   (the input card's toolbar row help text / button text must wrap to fit the **card width**;
 *   it used to blow out the card under English copy);
 * - the draft state doesn't show the context-usage ring (no session yet); it shows normally
 *   once inside a session;
 * - the start page's version line (version and build date) sits under the slogan at the name's
 *   left edge at every width, in both languages, and is one line wherever the counts sit beside
 *   the brand (it used to ride beside the name at some widths, drop under it at others, and break
 *   after "Last updated");
 * - a press beside the goal's open budget field, which saves the field, reaches the x it is on: the
 *   goal's own and the one of a skill after it, though the budget's text changes its width;
 * - the models page at 390x844 must not overflow horizontally, and text must not overlap
 *   (the group header's provider name used to get pushed out of the button box and overlap
 *   the group-level actions), and its model dialog opts every field out of browser autofill
 *   (the API-key box used to receive the account's saved password, the box above it the
 *   username);
 * - the models group header is a size container (the desktop sidebar narrows it while the
 *   viewport stays wide): narrow rows collapse every group action to an icon-only control
 *   (icon + aria-label + title kept, text label hidden — an action is never hidden outright)
 *   and neither the header nor the page overlaps or overflows at any width;
 * - every chat-page dropdown menu, opened at phone widths (375/390), must keep its panel
 *   inside the viewport and must not shove the page sideways (the model menu used to run
 *   ~34px off-screen left, the skills menu ~92px off-screen right — with its autofocused
 *   search box then horizontally scrolling the whole draft page — and the workspace menu
 *   ~143px off-screen right when the ownership pills share one row);
 * - the phone's menu button shows its icon, its count and the page's title beside each other (the
 *   count used to lie over the upper half of the icon);
 * - no page grows the **document**: the app shell is height-constrained and each page scrolls
 *   inside its own container, so a second scrollbar means either an absolutely positioned
 *   descendant escaped its scroller (the Traces tree and the Agent settings page both had one,
 *   visible only with a second Agent below a long list) or something that cannot shrink no
 *   longer fits — checked at 420/320/240px tall in both sidebar states, since the sidebar's
 *   chrome used to stop fitting below ~412px;
 * - the sidebar's "New chat" button has no background fill (same gray-scale style as nav items);
 * - the sidebar's rows stand in one order in both languages, Project / new chat / Agents / App
 *   Center (the system apps open from the App Center, which stays lit on their pages), with no
 *   native `title`; folded, the column of icons stays: the same entries in the same order, and
 *   the top bar's button brings the sidebar back;
 * - login page: a single brand penguin logo above the form (part of the form area; the
 *   background still only has the trace animation), the trace animation grows in after a
 *   delayed blank first paint, no two trace segments cross or touch (except where a fork shares
 *   an endpoint with its parent line), the language / theme controls work, and English sits
 *   left of 中文.
 */
import { randomUUID } from "node:crypto";
import { test, expect } from "@playwright/test";
import { answer } from "./approvals.mjs";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "layoutuser";
const P = "password123";

const docWidths = (page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

/** The pairs of visible leaf text elements whose rectangles intersect, by their words (2px tolerance; ancestor-descendant pairs excluded). */
const textOverlaps = (page) =>
  page.evaluate(() => {
    const isVisible = (el) => {
      const s = getComputedStyle(el);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
    };
    // What shows of it: text scrolled under a header, or in a row still unfolding, is cut off.
    const shown = (el) => {
      let { left, top, right, bottom } = el.getBoundingClientRect();
      for (let up = el.parentElement; up; up = up.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(up);
        const box = up.getBoundingClientRect();
        if (overflowX !== "visible")
          [left, right] = [Math.max(left, box.left), Math.min(right, box.right)];
        if (overflowY !== "visible")
          [top, bottom] = [Math.max(top, box.top), Math.min(bottom, box.bottom)];
      }
      return { left, top, right, bottom };
    };
    const leaves = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!isVisible(el)) continue;
      const hasText = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent && n.textContent.trim(),
      );
      if (!hasText) continue;
      const r = shown(el);
      if (r.right - r.left < 2 || r.bottom - r.top < 2) continue;
      leaves.push({ el, r });
    }
    const TOL = 2;
    const words = ({ el, r }) => {
      const slot = el.closest("[data-slot]")?.dataset.slot ?? el.tagName;
      return `${slot} "${el.textContent.trim().slice(0, 30)}" at ${Math.round(r.left)},${Math.round(r.top)}`;
    };
    const pairs = [];
    for (let i = 0; i < leaves.length; i += 1) {
      for (let j = i + 1; j < leaves.length; j += 1) {
        const a = leaves[i];
        const b = leaves[j];
        if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
        const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
        const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
        if (w > TOL && h > TOL) pairs.push(`${words(a)} / ${words(b)}`);
      }
    }
    return pairs;
  });

test("layout: en draft + context gauge + mobile models", async ({ page }) => {
  // English copy is longer, making it the worst case for layout wrapping. The language is the
  // account's (account-prefs.mjs).
  await provisionAndLogin(page.request, U, P);
  await setAccountPrefs(page.request, { lang: "en" });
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
          contextWindow: 200000,
          pricing: { cacheRead: 1, cacheWrite: 5, output: 10 },
        },
        {
          provider: "custom",
          modelId: "house-model-with-a-long-id-that-nobody-shortened-20261201",
          contextWindow: 200000,
        },
        { provider: "openai", modelId: "gpt-5.5", apiKey: "sk-mock2" },
        { provider: "google", modelId: "gemini-3.1-pro-preview" },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  // --- Draft page: must not overflow horizontally on desktop or mobile; no context ring in draft state ---
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${BASE}/chat/new`);
  await page.getByPlaceholder(/Type a message/).waitFor();
  let d = await docWidths(page);
  expect(d.scrollWidth, "draft @1280 no horizontal overflow").toBeLessThanOrEqual(d.clientWidth);
  await expect(page.getByRole("button", { name: /^Context usage/ })).toHaveCount(0);

  // Goal mode keeps its chip compact: the committed budget is a value button, while editing
  // happens in a fixed upward popover (never inline and never covering the objective textarea).
  await page.getByRole("button", { name: "More input options" }).click();
  await page.getByRole("menuitemcheckbox", { name: /Goal mode/ }).click();
  const budgetTrigger = page.getByRole("button", { name: "Budget unlimited" });
  await expect(budgetTrigger).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Token budget" })).toHaveCount(0);

  await budgetTrigger.click();
  const budget = page.getByRole("textbox", { name: "Token budget" });
  await expect(budget).toBeVisible();
  const budgetPanel = page.locator('[data-slot="popover-content"]').filter({ has: budget });
  await expect
    .poll(
      async () => {
        const panel = await budgetPanel.boundingBox();
        const trigger = await budgetTrigger.boundingBox();
        return panel !== null && trigger !== null && panel.y + panel.height <= trigger.y;
      },
      { message: "goal budget popover stays above its trigger" },
    )
    .toBe(true);

  await budget.fill("500k");
  await budget.press("Enter");
  await expect(page.getByRole("button", { name: "Budget 500k" })).toBeVisible();
  await expect(budget).toHaveCount(0);

  // Save explains an invalid draft. Escape restores the previously committed value.
  const committedBudget = page.getByRole("button", { name: "Budget 500k" });
  await committedBudget.click();
  await budget.fill("not-a-budget");
  await page.getByRole("button", { name: "Save budget" }).click();
  await expect(budget).toHaveAttribute("aria-invalid", "true");
  await expect(budget).toBeFocused();
  await budget.press("Escape");
  await expect(committedBudget).toBeVisible();

  // Any other close (outside click, toggling the trigger) commits a valid draft instead of
  // silently dropping it — typing a budget and clicking straight onto Send must keep it.
  await committedBudget.click();
  await budget.fill("750k");
  await page.getByPlaceholder(/Type a message/).click();
  const recommittedBudget = page.getByRole("button", { name: "Budget 750k" });
  await expect(recommittedBudget).toBeVisible();

  // An invalid draft refuses to close (outside clicks included) and disables Send — no click
  // sequence can fire a goal with the stale committed budget while the editor shows garbage.
  await page.getByPlaceholder(/Type a message/).fill("goal objective");
  await recommittedBudget.click();
  await budget.fill("not-a-budget");
  await expect(page.getByRole("button", { name: "Send", exact: true })).toBeDisabled();
  await page.getByPlaceholder(/Type a message/).click();
  await expect(budget).toBeVisible();
  // After refusing an outside click, the editor still accepts Escape.
  await page.keyboard.press("Escape");
  await expect(recommittedBudget).toBeVisible();

  // Escape cancels from any editor control, not just the input: a valid uncommitted draft
  // Tab-bed onto the save button still reverts instead of committing.
  await recommittedBudget.click();
  await budget.fill("123k");
  await budget.press("Tab");
  await page.keyboard.press("Escape");
  await expect(recommittedBudget).toBeVisible();
  await page.getByPlaceholder(/Type a message/).fill("");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  await recommittedBudget.click();
  d = await docWidths(page);
  expect(d.scrollWidth, "goal-mode draft @390 no horizontal overflow").toBeLessThanOrEqual(
    d.clientWidth,
  );
  const budgetPopoverBounds = await budgetPanel.evaluate((el) => {
    const rect = el.getBoundingClientRect();
    return { left: rect.left, right: rect.right, viewport: window.innerWidth };
  });
  expect(
    budgetPopoverBounds.left,
    "goal budget popover left edge on-screen",
  ).toBeGreaterThanOrEqual(0);
  expect(budgetPopoverBounds.right, "goal budget popover right edge on-screen").toBeLessThanOrEqual(
    budgetPopoverBounds.viewport,
  );

  // Leave the composer in its normal mode for the remaining layout assertions.
  await budget.press("Escape");
  await page.getByRole("button", { name: "Exit goal mode" }).click();

  // --- Session state shows the ring as usual (creating a session via the API and entering it directly, no need to actually run a Task) ---
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8" },
    })
  ).json();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${BASE}/chat/${sess.session.sessionId}`);
  await page.getByPlaceholder(/Type a message/).waitFor();
  await expect(page.getByRole("button", { name: /^Context usage/ })).toHaveCount(1);

  // --- Models page @390: must not overflow, text must not overlap ---
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/models`);
  // A phone has the list first, then the provider that is opened. Custom has a key, so it stands in
  // view with what can be used.
  const custom = page
    .getByRole("region", { name: "Ready to use", exact: true })
    .locator('[data-group="custom"] button');
  await expect(custom).toBeVisible();
  const fits = async (what) => {
    const { scrollWidth, clientWidth } = await docWidths(page);
    expect(scrollWidth, `${what} @390 no horizontal overflow`).toBeLessThanOrEqual(clientWidth);
    expect(await textOverlaps(page), `${what} @390 no overlapping text`).toEqual([]);
  };
  await fits("the providers");
  await custom.click();
  const model = page
    .locator('section[data-provider="custom"]')
    .getByRole("button", { name: "claude-4-8", exact: true });
  await expect(model).toBeVisible();
  await fits("a provider's models");
  // Beside an id that takes two lines, the context keeps to one: it shrank and broke in "200" and "K".
  const context = page
    .locator('[data-model="custom/house-model-with-a-long-id-that-nobody-shortened-20261201"]')
    .getByText("200K", { exact: true })
    .filter({ visible: true });
  const short = page
    .locator('[data-model="custom/claude-4-8"]')
    .getByText("200K", { exact: true })
    .filter({ visible: true });
  expect((await context.boundingBox()).height).toBe((await short.boundingBox()).height);

  // --- Model dialog: no field may invite the browser's saved login. The dialog's fields are
  // unowned (no <form>), so the browser groups them with the rest of the page and picks a
  // "username" box on its own — it used to fill the account credentials into the API key and
  // the field above it. A password box has to say "new-password": Chrome and Safari ignore
  // autocomplete="off" there. ---
  await model.click();
  const modelDialog = page.getByRole("dialog", { name: "claude-4-8" });
  // It opens on what the model does and costs; its fields are in the fold under that.
  await modelDialog.getByRole("button", { name: "Key, address and advanced settings" }).click();
  await expect(modelDialog.getByRole("textbox", { name: "API key" })).toBeVisible();
  const dialogFields = await modelDialog.locator("input").evaluateAll((inputs) =>
    inputs
      .filter((i) => i.type !== "checkbox" && i.type !== "file")
      .map((i) => ({
        type: i.type,
        autocomplete: i.getAttribute("autocomplete"),
        ignored: i.hasAttribute("data-1p-ignore") && i.getAttribute("data-lpignore") === "true",
      })),
  );
  expect(dialogFields.length, "model dialog fields found").toBeGreaterThan(3);
  expect(
    dialogFields.filter((f) => f.type === "password"),
    "the API-key box opts out as new-password",
  ).toEqual([{ type: "password", autocomplete: "new-password", ignored: true }]);

  // Showing the key and hiding it again leaves the caret where it was, so the reader types on.
  const key = page.locator('[data-slot="password-input"] input');
  await key.fill("sk-abc");
  await key.press("ArrowLeft");
  for (const shown of ["text", "password"]) {
    await page.locator('[data-slot="password-input-toggle"]').click();
    await expect(key).toHaveAttribute("type", shown);
    expect(await key.evaluate((i) => [i.selectionStart, i.selectionEnd]), shown).toEqual([5, 5]);
    await expect(key).toBeFocused();
  }
  expect(
    dialogFields.filter((f) => !["off", null].includes(f.autocomplete) && f.type !== "password"),
    "no other field declares an autofill role",
  ).toEqual([]);
  // Emptied again, or closing would ask about the unsaved key.
  await key.fill("");
  await page.keyboard.press("Escape");
  await expect(modelDialog).toHaveCount(0);

  // --- Sidebar "New chat" button: no background fill (its resting state outside the draft page should have a transparent background) ---
  await page.setViewportSize({ width: 1280, height: 720 });
  const newChat = page.locator("nav").getByRole("button", { name: "New chat" });
  await expect(newChat).toBeVisible();
  expect(
    await newChat.evaluate((el) => getComputedStyle(el).backgroundColor),
    "new-chat button has no background fill",
  ).toBe("rgba(0, 0, 0, 0)");
});

test("layout: About says the running version with its date whole, at every width", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "layoutversion", P);
  // A release build's stamped date: the line at its longest.
  const socket = await watchSocket(page);
  const running = await (await page.request.get(`${BASE}/api/version`)).json();
  const { version } = running;
  const stamped = { status: 200, body: { ...running, buildDate: "2026-10-13" } };
  socket.answer("GET", "/api/version", stamped);
  await page.route(`${BASE}/api/version`, async (route) => {
    const res = await route.fetch();
    await route.fulfill({
      response: res,
      json: { ...(await res.json()), buildDate: "2026-10-13" },
    });
  });

  for (const [lang, date] of [
    ["zh", "10月13日"],
    ["en", "Oct 13"],
  ]) {
    await setAccountPrefs(page.request, { lang });
    for (const width of [360, 640, 900, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}/settings/general`);
      const main = page.getByRole("main");
      await expect(
        main.getByText(new RegExp(`^v${version.replaceAll(".", "\\.")} ·$`)),
      ).toBeVisible();
      const day = main.getByText(date).first();
      await expect(day).toBeVisible();
      const box = await day.boundingBox();
      expect(box.x + box.width, `${lang} @${width}: the date is on the page`).toBeLessThan(width);
      const d = await docWidths(page);
      expect(d.scrollWidth, `${lang} @${width}: no sideways scroll`).toBeLessThanOrEqual(
        d.clientWidth,
      );
    }
  }
});

test("models: a provider keeps its name, its state and its actions at every width", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "modelwidthuser", P);
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`${BASE}/models`);

  // At 900 px the desktop sidebar still stands, and the list of providers beside it leaves the open
  // one what is over: the case of issue #294. A narrow page must never hide an action. TokenDance,
  // not yet connected, says so in words in the list, and has the ways to connect it right under its
  // name; everything else is in the menu at the end.
  const waiting = page.getByRole("region", { name: "还没有连接", exact: true });
  const entry = waiting.locator('[data-group="tokendance"] button');
  const provider = page.locator('section[data-provider="tokendance"]');
  const more = provider.getByRole("button", { name: "更多操作 TokenDance", exact: true });
  const parts = {
    name: provider.getByRole("heading").getByText("TokenDance", { exact: true }),
    more,
    "sign in": provider.getByRole("button", { name: "登录", exact: true }),
    key: provider.getByLabel("API 密钥", { exact: true }),
    connect: provider.getByRole("button", { name: "连接", exact: true }),
  };
  await entry.click();

  for (const width of [320, 390, 900, 1180, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const fits = async (what, shown) => {
      const right = await page.getByRole("main").evaluate((el) => el.getBoundingClientRect().right);
      for (const [name, part] of Object.entries(shown)) {
        await expect(part, `${name} @${width}`).toBeVisible();
        const box = await part.boundingBox();
        expect(box.x, `${name} @${width} is on the page`).toBeGreaterThanOrEqual(0);
        expect(box.x + box.width, `${name} @${width} is on the page`).toBeLessThanOrEqual(right);
        // As long as the words in it: nothing cut off its end.
        const cut = await part.evaluate((el) => el.scrollWidth - el.clientWidth);
        if (name !== "key") expect(cut, `${name} @${width} is whole`).toBeLessThanOrEqual(1);
      }
      expect(await textOverlaps(page), `${what} @${width}: no overlapping text`).toEqual([]);
      const d = await docWidths(page);
      expect(d.scrollWidth, `${what} @${width}: no sideways scroll`).toBeLessThanOrEqual(
        d.clientWidth,
      );
    };
    await fits("the provider", parts);
    const [name, menu] = [await parts.name.boundingBox(), await more.boundingBox()];
    expect(menu.x, `the menu @${width} is after the name`).toBeGreaterThanOrEqual(
      name.x + name.width,
    );
    await more.click();
    await expect(page.getByRole("menuitem", { name: "添加模型" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("menu")).toHaveCount(0);
    // Where there is room for one of the two only, the list is one press back.
    const back = page.locator('[data-slot="list-detail-back"]');
    const alone = await back.isVisible();
    if (alone) await back.click();
    await fits("the list", { "the state in words": waiting.getByRole("heading"), entry });
    if (alone) await entry.click();
  }
});

test("layout: the sidebar — order, bilingual names, and the same entries as icons once folded", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "railuser", P);
  await setAccountPrefs(page.request, { lang: "en" });
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [{ provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock" }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${BASE}/chat`);
  const sidebar = page.locator('[data-slot="sidebar-container"]');
  const entries = sidebar.locator(
    ':is([data-slot="sidebar-header"], nav:not(:has([data-app-row]))) :is(a, button):visible',
  );
  const attrs = (name) =>
    entries.evaluateAll((els, n) => els.map((el) => el.getAttribute(n) || null), name);
  // The switcher appends the current Project (" · …") to its name, and an entry on a badge trail
  // what is waiting. The order is about the names.
  const names = async () =>
    (
      await entries.evaluateAll((els) =>
        els.map((el) => el.getAttribute("aria-label") ?? el.textContent.trim()),
      )
    ).map((name) => name.split(" · ")[0]);
  for (const [lang, order, hide, show] of [
    ["en", ["Project", "New chat", "Agents", "App Center"], "Collapse sidebar", "Expand sidebar"],
    ["zh", ["Project", "新建对话", "Agent", "应用中心"], "收起侧栏", "展开侧栏"],
  ]) {
    await setAccountPrefs(page.request, { lang });
    await page.reload();
    await expect(entries).toHaveCount(order.length);
    expect(await names(), `order (${lang})`).toEqual(order);
    // A native title would open a second, slower tooltip.
    expect(await attrs("title"), `no native tooltips (${lang})`).toEqual(order.map(() => null));
    await page.getByRole("button", { name: hide }).first().click();
    await expect(page.locator(".ui-shell[data-folding]")).toHaveCount(0);
    // Folded, the column of icons stays: the same entries under the same names, each a square.
    expect(await names(), `folded (${lang})`).toEqual(order);
    const boxes = await entries.evaluateAll((els) =>
      els.map((el) => el.getBoundingClientRect().toJSON()),
    );
    for (const box of boxes) expect(Math.abs(box.width - box.height)).toBeLessThanOrEqual(2);
    await page.getByRole("button", { name: show }).first().click();
    await expect(page.locator('[data-find-region="sessions"]').first()).toBeVisible();
  }

  // --- Entries navigate and light as "you are here"; a system app the App Center opened has a row
  // of its own, which is lit in its place ---
  const lit = (locator) => expect(locator).toHaveAttribute("data-active");
  await sidebar.getByRole("button", { name: "新建对话" }).first().click();
  await expect(page).toHaveURL(`${BASE}/chat/new`);
  await lit(sidebar.getByRole("button", { name: "新建对话" }).first());
  await sidebar.getByRole("link", { name: "应用中心" }).click();
  await expect(page).toHaveURL(`${BASE}/apps`);
  await lit(sidebar.getByRole("link", { name: "应用中心" }));
  await page.locator('li[data-app="system_agent/plugins"] button').first().click();
  await expect(page).toHaveURL(`${BASE}/plugins`);
  await lit(sidebar.locator('[data-app-row="system_agent/plugins"]'));
  await expect(sidebar.getByRole("link", { name: "应用中心" })).not.toHaveAttribute("data-active");
});

test("layout: the phone's menu button keeps its icon clear of its count", async ({ page }) => {
  await provisionAndLogin(page.request, "layoutcount", P);
  await setAccountPrefs(page.request, { lang: "en" });
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  // One model of its own: every preset it lacks is then an update to count.
  await page.request.put(`${BASE}/api/projects/${projects[0].projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [{ provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock", baseUrl: MOCK }],
    },
  });
  await page.setViewportSize({ width: 640, height: 844 });
  // A page with a bar of its own, and one under the shell's bar.
  for (const path of ["/chat", "/agents"]) {
    await page.goto(`${BASE}${path}`);
    const count = page.locator("[data-sidebar='trigger'] [data-slot=corner-count]");
    await expect(count).toBeVisible({ timeout: 60_000 });
    const gaps = await count.evaluate((el) => {
      const button = el.closest("button");
      const bar = document.querySelector("[data-phone-bar]") ?? button.closest("header");
      const title = [...bar.querySelectorAll("*")].find(
        (e) => !button.contains(e) && !e.childElementCount && e.textContent.trim() && e.offsetWidth,
      );
      const at = el.getBoundingClientRect();
      return [
        at.left - button.querySelector("svg").getBoundingClientRect().right,
        title.getBoundingClientRect().left - at.right,
      ];
    });
    for (const gap of gaps) expect(gap, path).toBeGreaterThan(0);
  }
});

test("layout: the phone's start page has its panel switch in the one bar", async ({ page }) => {
  await provisionAndLogin(page.request, "layoutswitch", P);
  await setAccountPrefs(page.request, { lang: "en" });
  // A keyed model, or the question for a key lies over the page.
  const { projects } = await (await page.request.get(`${BASE}/api/projects`)).json();
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${BASE}/api/projects/${projects[0].projectId}/models`, {
    data: {
      defaultModel: model,
      models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK, contextWindow: 200000 }],
    },
  });
  expect(put.ok(), await put.text()).toBeTruthy();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/chat/new`);
  const toggle = page.getByTestId("dock-toggle-bottom");
  await expect(toggle).toHaveCount(1, { timeout: 60_000 });
  const button = await toggle.boundingBox();
  const bar = await page.locator("header", { hasText: "PenguinHarness" }).first().boundingBox();
  expect(button.y).toBeGreaterThanOrEqual(bar.y);
  expect(button.y + button.height).toBeLessThanOrEqual(bar.y + bar.height);
  // The bar lies over nothing of it: the press arrives.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
});

test("layout: mobile chat dropdowns stay inside the viewport", async ({ page }) => {
  await provisionAndLogin(page.request, "layoutdropdowns", P);
  await setAccountPrefs(page.request, { lang: "en" });
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  // Keyed models unblock the draft page (no "missing key" modal); the long-id model pushes the
  // model menu's w-max width to its clamp, and the key-less one adds the show-all expander row.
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
        { provider: "openai", modelId: "gpt-5.5", apiKey: "sk-mock2" },
        {
          provider: "custom",
          modelId: "anthropic/claude-sonnet-4-5-thinking-preview",
          apiKey: "sk-mock3",
        },
        { provider: "google", modelId: "gemini-3.1-pro-preview" },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  /** The one open menu, list or dialog of a picker. */
  const panel = page.locator('[role="menu"], [role="dialog"]').filter({ visible: true });
  /** Assert the one open picker and the page itself stay inside the viewport. */
  const checkPanel = async (name) => {
    await expect(panel, `${name}: open`).toHaveCount(1);
    // Measured once it has opened: at rest, not on the way.
    await expect
      .poll(() => panel.evaluate((el) => el.getAnimations().length), `${name}: at rest`)
      .toBe(0);
    const m = await panel.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // A horizontally scrolled ancestor is the old failure mode: the menu's autofocused
      // search box dragged the overflowing panel into view, shoving the page sideways.
      let scrolled = 0;
      for (let p = el.parentElement; p; p = p.parentElement) {
        scrolled = Math.max(scrolled, Math.abs(p.scrollLeft));
      }
      // On-screen coordinates alone don't prove the panel is *painted*: an ancestor may clip it
      // or something may cover it while its rect stays intact. So its corners are looked up.
      const inside = [
        [r.left + 12, r.top + 12],
        [r.right - 12, r.bottom - 12],
      ].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
      return { rect: [r.left, r.top, r.right, r.bottom], inside, scrolled };
    });
    const { width, height } = page.viewportSize();
    const [left, top, right, bottom] = m.rect;
    expect(left, `${name}: left edge on-screen`).toBeGreaterThanOrEqual(0);
    expect(top, `${name}: top edge on-screen`).toBeGreaterThanOrEqual(0);
    expect(right, `${name}: right edge on-screen`).toBeLessThanOrEqual(width);
    expect(bottom, `${name}: bottom edge on-screen`).toBeLessThanOrEqual(height);
    expect(m.inside, `${name}: not clipped or covered`).toBe(true);
    expect(m.scrolled, `${name}: page not scrolled sideways`).toBe(0);
    const d = await docWidths(page);
    expect(d.scrollWidth, `${name}: no horizontal overflow`).toBeLessThanOrEqual(d.clientWidth);
  };
  const check = async (picker, where) => {
    await page.getByRole("main").getByRole("button", { name: picker }).click();
    await checkPanel(`${picker} @${where}`);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  };
  // The model's picker holds the thinking level too.
  const pickers = [/^Permissions: /, "More input options", /, Choose model$/];

  // Draft page, the common phone widths: the composer's pickers, and those that say who works
  // where, which only a conversation not yet started offers.
  for (const vp of [
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto(`${BASE}/chat/new`);
    await page.getByPlaceholder(/Type a message/).waitFor();
    for (const picker of [...pickers, /, choose agent$/, /, Workspace$/, /, choose machine$/])
      await check(picker, `draft ${vp.width}`);
    // A long note, over a button of the folder window.
    await page
      .getByRole("main")
      .getByRole("button", { name: /, Workspace$/ })
      .click();
    await page.getByRole("button", { name: "Start in a temporary workspace" }).hover();
    const note = page.locator('[data-slot="tooltip-content"]').filter({ visible: true });
    await expect(note).toContainText("/workspaces/");
    await expect
      .poll(() => note.evaluate((el) => el.getAnimations().length), "the note is at rest")
      .toBe(0);
    const noteBox = await note.boundingBox();
    expect(noteBox.x, `note @${vp.width}: left`).toBeGreaterThanOrEqual(0);
    expect(noteBox.x + noteBox.width, `note @${vp.width}: right`).toBeLessThanOrEqual(vp.width);
    await page.mouse.move(0, 0);
    await page.keyboard.press("Escape");
    await expect(panel).toHaveCount(0);
  }

  // Session state (bottom-docked composer, the pickers open upward) — checked idle **and** while
  // a Task runs (an always-ask session parks on a pending approval), at the narrowest widths we
  // support.
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
    })
  ).json();
  for (const vp of [
    { width: 320, height: 640 },
    { width: 375, height: 667 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto(`${BASE}/chat/${sess.session.sessionId}`);
    await page.getByPlaceholder(/Type a message/).waitFor();
    for (const picker of pickers) await check(picker, `session ${vp.width}`);
  }

  // Running state: send a message, wait for the pending approval (the run stays running), then
  // re-open what a running Task leaves open: its model stays as it is until it is done. The
  // composer stays enabled for steering, so the row is at its busiest here — this is the state
  // the toolbar overflowed in.
  await page.getByPlaceholder(/Type a message/).fill("Help me set up @theme");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  const allow = page.getByRole("button", { name: "Allow once", exact: true });
  const deny = page.getByRole("button", { name: "Deny", exact: true });
  await allow.waitFor();
  for (const picker of pickers.slice(0, 2)) await check(picker, "running 375");
  // …and the toolbar itself still fits, with the merged Stop/Send button reachable.
  const running = await docWidths(page);
  expect(running.scrollWidth, "running toolbar: no horizontal overflow").toBeLessThanOrEqual(
    running.clientWidth,
  );
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toBeVisible();

  // Running + pending approval at 390x844: every running-state row must stay one line below
  // sm — the page must not scroll sideways, the work-group header must not wrap to a second
  // line, and the Allow/Deny action buttons read as text at every breakpoint (per review:
  // buttons the user presses must be words, iconic shorthand is for passive indicators only).
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(200);
  const d390 = await docWidths(page);
  expect(d390.scrollWidth, "running @390 no horizontal overflow").toBeLessThanOrEqual(
    d390.clientWidth,
  );
  // Single line = ~33px (py-2 + one text line); a wrapped header would measure ~48px+.
  const workHeader = page.locator("[data-step-view]").last().locator("[data-group-header]");
  expect(
    await workHeader.evaluate((el) => el.clientHeight),
    "work-group header stays single-line @390",
  ).toBeLessThanOrEqual(40);
  // The words themselves are rendered — not a glyph with an aria-label.
  await expect(allow).toHaveText(/^Allow once/, { useInnerText: true });
  await expect(deny).toHaveText(/^Deny/, { useInnerText: true });
  expect(await textOverlaps(page), "running @390 no overlapping text").toEqual([]);

  // While PENDING the one-line rule yields on purpose: the user must read the whole command
  // before deciding, so it stands in a box of its own that wraps and never clips sideways.
  const command = page.getByRole("region", { name: "Command", exact: true });
  await expect(command, "full command shown while pending @390").toHaveText("ls -la");
  expect(
    await command.evaluate((el) => el.scrollWidth > el.clientWidth + 1),
    "pending command not clipped @390",
  ).toBe(false);

  // Approve and let the turn finish: the per-reply stats footer must keep to its one fixed
  // line at 390 (it used to wrap its chips onto a clipped second row that painted over the
  // content below). On phones the row is slimmed to FIT: TPS is dropped and cost/elapsed use
  // compact decimals, the hidden-scrollbar sideways scroll remaining only as a fallback; the
  // copy button sits outside the scroll area so it can't scroll out of reach.
  await answer(allow);
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  const footer = page
    .locator('[data-slot="message-footer"]')
    .filter({ has: page.getByRole("button", { name: "Copy reply" }) })
    .first();
  // Below sm the footer is ALWAYS visible at rest (no hover on touch screens — hover-gated
  // opacity meant phones could never see the stats at all); ≥sm keeps the hover reveal, which
  // chat.spec asserts at desktop width.
  await page.mouse.move(0, 0);
  await expect(footer, "stats footer visible at rest @390").toHaveCSS("opacity", "1");
  // The USER message's footer (time + copy, bubble bottom-right) gets the same treatment:
  // always visible below sm, since touch has no hover to reveal it with.
  const userCopy = page.getByRole("button", { name: "Copy message" }).first();
  await expect(userCopy, "user copy button visible at rest @390").toBeVisible();
  await expect(
    page.locator('[data-slot="message-footer"]').filter({ has: userCopy }),
    "user footer visible at rest @390",
  ).toHaveCSS("opacity", "1");
  // At 390 the line keeps the time and how long the turn took; the other readings leave it, and
  // the "…" at its end names every one of them.
  // A reading is its value, then its name in words for a screen reader.
  const readingOf = (name) => footer.getByText(name, { exact: true }).locator("..");
  await expect(readingOf("Elapsed"), "elapsed shown @390").toBeVisible();
  await expect(readingOf("Elapsed"), "elapsed says how long @390").toContainText(/\d+(\.\d+)?m?s/);
  for (const reading of ["Input tokens", "Output tokens", "Output TPS"]) {
    const stat = readingOf(reading);
    await expect(stat, `${reading} in DOM`).toHaveCount(1);
    await expect(stat, `${reading} hidden @390`).toBeHidden();
  }
  await footer.getByRole("button", { name: "More usage" }).click();
  for (const reading of ["Input tokens", "Output tokens", "Output TPS", "Elapsed"])
    await expect(
      page.locator('[data-slot="popover-content"] dt').getByText(reading, { exact: true }),
      `${reading} behind the "…" @390`,
    ).toBeVisible();
  await page.keyboard.press("Escape");
  // With those gone and compact decimals the common case FITS at 390 — no sideways scroll
  // needed (the scroll container remains only as a fallback for extreme values).
  const statsSpan = footer.locator("span").first();
  const fit = await statsSpan.evaluate((el) => ({ sw: el.scrollWidth, cw: el.clientWidth }));
  expect(fit.sw, "stats row fits @390 without scrolling").toBeLessThanOrEqual(fit.cw + 1);
  const footerH = await footer.evaluate((el) => ({
    client: el.clientHeight,
    scroll: el.scrollHeight,
  }));
  expect(footerH.scroll, "stats footer stays single-line @390").toBeLessThanOrEqual(
    footerH.client + 1,
  );
  const copyBox = await page.getByRole("button", { name: "Copy reply" }).first().boundingBox();
  expect(copyBox.x, "copy button not pushed off-screen left @390").toBeGreaterThanOrEqual(0);
  expect(copyBox.x + copyBox.width, "copy button pinned on-screen @390").toBeLessThanOrEqual(390);
  // Inner scroll containers are fine; the page itself must not gain a sideways scroll.
  const dDone = await docWidths(page);
  expect(dDone.scrollWidth, "finished @390 no horizontal overflow").toBeLessThanOrEqual(
    dDone.clientWidth,
  );

  // An approval is said to a screen reader only, and the header stays one line.
  await page.locator("button[aria-expanded]").filter({ hasText: "Done" }).last().click();
  const toolHeader = page
    .locator("[data-slot=tool-call] button[aria-expanded]")
    .filter({ hasText: "Approved by you" })
    .first();
  await expect(toolHeader, "the row says who approved it @390").toBeVisible();
  await expect(toolHeader.locator(".sr-only", { hasText: "Approved by you" })).toHaveCount(1);
  expect(
    await toolHeader.evaluate((el) => el.clientHeight),
    "tool-call row stays single-line @390",
  ).toBeLessThanOrEqual(40);
  expect(await textOverlaps(page), "finished @390 no overlapping text").toEqual([]);

  // A DENIED call says so once, in words, on the folded group and on its row, and never "Done"
  // or "aborted" (the status the denial feeds back). Fresh session: the mock answers with plain
  // text once any tool_result exists in the history.
  const sess2 = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
    })
  ).json();
  await page.goto(`${BASE}/chat/${sess2.session.sessionId}`);
  await page.getByPlaceholder(/Type a message/).fill("Help me check the directory");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await answer(deny);
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  const deniedGroup = page.locator("button[aria-expanded]").filter({ hasText: "Denied by you" });
  await expect(page.locator("button[aria-expanded]").filter({ hasText: "Done" })).toHaveCount(0);
  await deniedGroup.last().click();
  const deniedHeader = page
    .locator("[data-slot=tool-call] button[aria-expanded]")
    .filter({ hasText: "Denied by you" })
    .first();
  await expect(deniedHeader, "the row says who denied it @390").toBeVisible();
  await expect(
    deniedHeader.getByText("aborted"),
    "no duplicate aborted badge on a denied call",
  ).toHaveCount(0);
  expect(
    await deniedHeader.evaluate((el) => el.clientHeight),
    "denied row stays single-line @390",
  ).toBeLessThanOrEqual(40);
});

/**
 * The app shell is height-constrained: every page scrolls inside its own container and the
 * document itself must never scroll. What breaks that is an absolutely positioned descendant
 * whose containing block is the initial containing block — nothing between it and the root
 * clips it, so its static position past the fold grows the **document**, producing a second
 * scrollbar that drags the whole shell up. The Traces tree and the Agent settings page both
 * had one (the `sr-only` file inputs of their import controls), visible only once a second
 * Agent sat below a long list. This sweep is the general guard: with the data that exposes it,
 * no page may grow the document.
 */
test("layout: no page grows the document (absolute descendants stay in their scroller)", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "layoutheight", P);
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
  // A second Agent is what moves an import control below the fold; the Traces tree only lists
  // Sessions that have a Trace file, so each one has to actually run a Task.
  const second = await page.request.post(`${BASE}/api/projects/${projectId}/agents`, {
    data: { agentId: "agent_two", name: "Agent Two" },
  });
  // 409 = the Agent survives from an earlier run of this spec against the same data root
  // (provisioning is idempotent by convention here, so a spec can be rerun on its own).
  expect([201, 409], "create second agent").toContain(second.status());
  for (const agentId of ["default_agent", "agent_two"]) {
    for (let i = 0; i < (agentId === "default_agent" ? 14 : 2); i += 1) {
      const created = await (
        await page.request.post(`${BASE}/api/projects/${projectId}/agents/${agentId}/sessions`, {
          data: { provider: "custom", modelId: "claude-4-8" },
        })
      ).json();
      await page.request.post(`${BASE}/api/sessions/${created.session.sessionId}/tasks`, {
        data: { input: [{ type: "text", text: "hi" }] },
      });
    }
  }

  // A short viewport puts the second Agent's node below the fold with a handful of Sessions
  // instead of dozens — the same geometry a full-height window reaches with a longer list.
  await page.setViewportSize({ width: 1440, height: 420 });
  const paths = ["/chat", "/agents", "/agents/default_agent", "/plugins", "/models"];
  const grewBy = (p) =>
    p.evaluate(() => {
      const de = document.documentElement;
      return de.scrollHeight - de.clientHeight;
    });
  const overflowing = [];
  for (const path of paths) {
    await page.goto(`${BASE}${path}`);
    await page.waitForTimeout(1200);
    const grew = await grewBy(page);
    if (grew > 0) overflowing.push(`${path} (+${grew}px)`);
  }
  expect(overflowing, "pages whose document scrolls").toEqual([]);

  // The other way to grow the document: content that cannot shrink. The sidebar's own chrome
  // (Project switcher, New chat, eight nav entries, user row) used to be fixed height and
  // stopped fitting below ~412px — a window that short is reachable by browser zoom or docked
  // devtools. The nav now scrolls with the session list, so it shrinks to nothing instead of
  // pushing the page out.
  const toggle = page.getByRole("button", { name: "收起侧栏" });
  for (const height of [420, 320, 240]) {
    await page.setViewportSize({ width: 1440, height });
    await page.goto(`${BASE}/chat`);
    await page.waitForTimeout(900);
    expect(await grewBy(page), `pinned sidebar @${height}`).toBe(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/chat`);
  await toggle.click();
  for (const height of [420, 320, 240]) {
    await page.setViewportSize({ width: 1440, height });
    await page.waitForTimeout(700);
    expect(await grewBy(page), `sidebar hidden @${height}`).toBe(0);
  }
});

test("layout: login — one form, and the language and appearance beside it", async ({ page }) => {
  await page.goto(`${BASE}/login`);
  await expect(page.getByRole("heading", { level: 1, name: "登录" })).toBeVisible();
  // The brand's penguin is the page's one picture.
  await expect(page.locator("img")).toHaveCount(1);
  await expect(page.locator('img[src*="penguin-logo"]')).toBeVisible();

  // Both follow the system until chosen, and a choice takes effect at once.
  await page.getByRole("combobox", { name: "语言" }).click();
  await page.getByRole("option", { name: "English" }).click();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeVisible();
  const mode = page.getByRole("combobox", { name: "Mode" });
  await mode.click();
  await page.getByRole("option", { name: "Dark" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await mode.click();
  await page.getByRole("option", { name: "Light" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "中文" }).click();
  await expect(page.getByRole("button", { name: "登录", exact: true })).toBeVisible();
});

test("a press beside the open budget field reaches the x it is on", async ({ page }) => {
  const user = `layoutgoal${randomUUID().slice(0, 8)}`;
  await provisionAndLogin(page.request, user, P);
  await setAccountPrefs(page.request, { initialPasswordBannerDismissed: true, lang: "en" });
  // Without a model, a dialog stands over New chat.
  const project = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0];
  const model = { provider: "custom", modelId: "claude-4-8" };
  const put = await page.request.put(`${BASE}/api/projects/${project.projectId}/models`, {
    data: { defaultModel: model, models: [{ ...model, apiKey: "sk-mock", baseUrl: MOCK }] },
  });
  expect(put.ok(), "put models").toBeTruthy();
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${BASE}/chat/new`);
  const box = page.locator('[data-slot="composer"]').filter({ visible: true });
  const goalX = box.getByRole("button", { name: "Exit goal mode" });
  const skillX = box.getByRole("button", { name: "Remove skill agent-initialization" });
  const budget = page.getByRole("textbox", { name: "Token budget" });

  /**
   * Goal mode with 500k, its field open with `words` in it; then a press on `x`, held a moment. The
   * menu, and the field Enter closed, are gone before the field opens: each hands the caret back to
   * the message as it goes, and a press saves the field as it goes down only if the field has it.
   */
  const pressWith = async (words, x) => {
    await box.getByRole("button", { name: "More input options" }).click();
    await page.getByRole("menuitemcheckbox", { name: /Goal mode/ }).click();
    await expect(page.getByRole("menu")).toHaveCount(0);
    await box.getByRole("button", { name: "Budget unlimited" }).click();
    await budget.fill("500k");
    await budget.press("Enter");
    await expect(budget).toHaveCount(0);
    await box.getByRole("button", { name: "Budget 500k" }).click();
    await budget.fill(words);
    await x.hover();
    await page.mouse.down();
    await expect(budget).toHaveCount(0);
    await page.mouse.up();
  };
  for (const words of ["", "5"]) {
    await pressWith(words, goalX);
    await expect(goalX, `"${words}" in the field`).toHaveCount(0);
  }

  await box.locator("textarea").fill("/agent-initialization");
  await page.getByRole("option", { name: /^\/agent-initialization/ }).click();
  await pressWith("", skillX);
  await expect(skillX).toHaveCount(0);
  await expect(box.getByRole("button", { name: "Budget unlimited" })).toHaveText(
    "Budget unlimited",
  );
});
