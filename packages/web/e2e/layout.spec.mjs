/**
 * Layout regressions:
 * - the English draft page must not overflow horizontally on desktop (1280) or mobile (390)
 *   (the input card's toolbar row help text / button text must wrap to fit the **card width**;
 *   it used to blow out the card under English copy);
 * - the draft state doesn't show the context-usage ring (no session yet); it shows normally
 *   once inside a session;
 * - the start page's version line (version and build date) closes the page under the examples,
 *   centred and on one line, at every width and in both languages;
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
 * - no page grows the **document**: the app shell is height-constrained and each page scrolls
 *   inside its own container, so a second scrollbar means either an absolutely positioned
 *   descendant escaped its scroller (the Traces tree and the Agent settings page both had one,
 *   visible only with a second Agent below a long list) or something that cannot shrink no
 *   longer fits — checked at 420/320/240px tall in both sidebar states, since the sidebar's
 *   chrome used to stop fitting below ~412px;
 * - the sidebar's "New chat" button has no background fill (same gray-scale style as nav items);
 * - the collapsed rail shows, in product-specified order, last conversation / new chat /
 *   Agents / App Center (the system apps open from the App Center, which stays lit on their
 *   pages), each labeled by a localized (en + zh) styled tooltip on hover and by no native
 *   `title` (two tooltips would stack); "last conversation" targets the most recently active
 *   non-archived session and is disabled while none exists; expanding from the rail restores
 *   the pinned sidebar;
 * - login page: a single brand penguin logo above the form (part of the form area; the
 *   background still only has the trace animation), the trace animation grows in after a
 *   delayed blank first paint, no two trace segments cross or touch (except where a fork shares
 *   an endpoint with its parent line), the language / theme controls work, and English sits
 *   left of 中文.
 */
import { test, expect } from "@playwright/test";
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

/** Count of pairwise rectangle intersections among visible leaf text elements (2px tolerance; ancestor-descendant pairs excluded). */
const textOverlaps = (page) =>
  page.evaluate(() => {
    const isVisible = (el) => {
      const s = getComputedStyle(el);
      return s.visibility !== "hidden" && s.display !== "none" && Number(s.opacity) > 0.05;
    };
    // What is left of the element's box inside every ancestor that clips: a folded group keeps
    // its rows in the document at full height, painted nowhere.
    const painted = (el) => {
      const { left, right, top, bottom } = el.getBoundingClientRect();
      const r = { left, right, top, bottom };
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(p);
        if (overflowX === "visible" && overflowY === "visible") continue;
        const clip = p.getBoundingClientRect();
        r.left = Math.max(r.left, clip.left);
        r.right = Math.min(r.right, clip.right);
        r.top = Math.max(r.top, clip.top);
        r.bottom = Math.min(r.bottom, clip.bottom);
      }
      return r;
    };
    // The Shortcuts ball floats over the page on purpose: a person drags it out of the way.
    const ball = '[data-testid="dock-launcher"]';
    const leaves = [];
    for (const el of document.querySelectorAll("body *")) {
      if (!isVisible(el) || el.closest(ball)) continue;
      const hasText = [...el.childNodes].some(
        (n) => n.nodeType === 3 && n.textContent && n.textContent.trim(),
      );
      if (!hasText) continue;
      const r = painted(el);
      if (r.right - r.left < 2 || r.bottom - r.top < 2) continue;
      leaves.push({ el, r });
    }
    const TOL = 2;
    const words = (leaf) => leaf.el.textContent.trim().slice(0, 40);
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

/** An open menu or popover panel: in place, or in the portal the composer's menus open in. */
const MENU_PANEL = "div.anim-pop.z-menu, div.anim-pop.z-popover";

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
  await expect(page.locator('[data-tooltip*="Context usage"]')).toHaveCount(0);

  // Goal mode keeps its chip compact: the committed budget is a value button, while editing
  // happens in a fixed upward popover (never inline and never covering the objective textarea).
  await page.getByRole("button", { name: "More input options" }).click();
  await page.getByRole("button", { name: /Goal mode/ }).click();
  const budgetTrigger = page.getByRole("button", { name: "Budget unlimited" });
  await expect(budgetTrigger).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Token budget" })).toHaveCount(0);

  await budgetTrigger.click();
  const budget = page.getByRole("textbox", { name: "Token budget" });
  await expect(budget).toBeVisible();
  const budgetPanel = page.locator(MENU_PANEL).filter({ has: budget });
  const panelBox = await budgetPanel.boundingBox();
  const triggerBox = await budgetTrigger.boundingBox();
  expect(
    panelBox.y + panelBox.height,
    "goal budget popover stays above its trigger",
  ).toBeLessThanOrEqual(triggerBox.y);

  await budget.fill("500k");
  await budget.press("Enter");
  await expect(page.getByRole("button", { name: "Budget 500k" })).toBeVisible();
  await expect(budget).toHaveCount(0);

  // Invalid edits stay local to the popover: save is disabled and Escape restores the
  // previously committed value rather than poisoning the send state.
  const committedBudget = page.getByRole("button", { name: "Budget 500k" });
  await committedBudget.click();
  await budget.fill("not-a-budget");
  await expect(page.getByRole("button", { name: "Save budget" })).toBeDisabled();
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
  // Escape is focus-independent: after the refused outside click, focus sits in the
  // objective textarea — Escape must still cancel the editor from there.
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
  await expect(page.locator('[data-tooltip*="Context usage"]')).toHaveCount(1);

  // --- Models page @390: must not overflow, text must not overlap ---
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${BASE}/models`);
  // Groups start folded, the last ones behind one row: open them all, so their rows count too.
  await page.getByRole("button", { name: /more groups?/ }).click();
  const folded = page.locator(
    '[data-slot="head"] button[aria-expanded="false"]:has([data-slot="name"])',
  );
  while ((await folded.count()) > 0) await folded.first().click();
  await page.getByText("claude-4-8").first().click({ trial: true });
  d = await docWidths(page);
  expect(d.scrollWidth, "models @390 no horizontal overflow").toBeLessThanOrEqual(d.clientWidth);
  // Tall enough to show the whole list at once.
  await page.setViewportSize({ width: 390, height: 3000 });
  expect(await textOverlaps(page), "models @390 no overlapping text").toEqual([]);
  await page.setViewportSize({ width: 390, height: 844 });

  // --- Model dialog: no field may invite the browser's saved login. The dialog's fields are
  // unowned (no <form>), so the browser groups them with the rest of the page and picks a
  // "username" box on its own — it used to fill the account credentials into the API key and
  // the field above it. A password box additionally has to say "new-password": Chrome and
  // Safari ignore autocomplete="off" there. ---
  await page.getByText("claude-4-8").first().click();
  const dialogFields = await page.evaluate(() =>
    [...document.querySelectorAll("input")]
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
  expect(
    dialogFields.filter((f) => f.autocomplete !== "off" && f.type !== "password"),
    "no other field declares an autofill role",
  ).toEqual([]);
  expect(
    dialogFields.filter((f) => !f.ignored),
    "every field carries the password-manager opt-out",
  ).toEqual([]);
  await page.keyboard.press("Escape");

  // --- Sidebar "New chat" button: no background fill (its resting state outside the draft page should have a transparent background) ---
  await page.setViewportSize({ width: 1280, height: 720 });
  const newChat = page.locator("nav").getByRole("button", { name: "New chat" });
  await expect(newChat).toBeVisible();
  expect(
    await newChat.evaluate((el) => getComputedStyle(el).backgroundColor),
    "new-chat button has no background fill",
  ).toBe("rgba(0, 0, 0, 0)");
});

test("layout: start page version line closes the page, centred, at every width", async ({
  page,
}) => {
  await provisionAndLogin(page.request, "layoutversion", P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  const projectId = projects.projects[0].projectId;
  const put = await page.request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: [{ provider: "custom", modelId: "claude-4-8", apiKey: "sk-mock", baseUrl: MOCK }],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();
  // A release build's stamped date: the line at its longest. A newer release waiting no longer
  // adds to it — the update button beside the account is where that shows.
  const version = await (await page.request.get(`${BASE}/api/version`)).json();
  const socket = await watchSocket(page);
  socket.answer("GET", "/api/version", {
    status: 200,
    body: { ...version, buildDate: "2026-10-13" },
  });
  const update = {
    status: 200,
    body: {
      currentVersion: version.version,
      buildDate: "2026-10-13",
      latestVersion: "99.0.0",
      updateAvailable: true,
      releaseUrl: null,
      publishedAt: null,
      checkedAt: new Date().toISOString(),
    },
  };
  for (const query of ["", "?force=1"])
    socket.answer("GET", "/api/version/update-check" + query, update);

  for (const lang of ["zh", "en"]) {
    await setAccountPrefs(page.request, { lang });
    for (const width of [360, 640, 900, 1280]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${BASE}/chat/new`);
      const line = page.locator("p").filter({ hasText: /^v\d+\.\d+\.\d+ ·/ });
      await line.waitFor();
      const g = await line.evaluate((p) => {
        const range = document.createRange();
        range.selectNodeContents(p);
        const text = range.getBoundingClientRect();
        const scroller = p.closest(".overflow-y-auto");
        const page = scroller.getBoundingClientRect();
        const examples = p.previousElementSibling.getBoundingClientRect();
        const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)));
        return {
          under: text.top - examples.bottom,
          offCentre: Math.abs((text.left + text.right) / 2 - (page.left + page.right) / 2),
          belowFoot: p.getBoundingClientRect().bottom - (page.top + scroller.scrollHeight),
          lines: tops.size,
          overflow: scroller.scrollWidth - scroller.clientWidth,
        };
      });
      expect(g.under, `${lang} @${width}: it is under the examples`).toBeGreaterThanOrEqual(0);
      expect(g.offCentre, `${lang} @${width}: it is centred`).toBeLessThan(8);
      expect(g.belowFoot, `${lang} @${width}: the page ends after it`).toBeLessThanOrEqual(0);
      expect(g.lines, `${lang} @${width}: one line`).toBe(1);
      expect(g.overflow, `${lang} @${width}: no sideways scroll`).toBeLessThanOrEqual(0);
    }
  }
});

test("models: group header actions collapse to icons instead of disappearing", async ({ page }) => {
  await provisionAndLogin(page.request, "modelwidthuser", P);
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.setViewportSize({ width: 900, height: 900 });
  await page.goto(`${BASE}/models`);

  // The 900px viewport still renders the desktop sidebar, leaving only ~560px for a group
  // header. That is the issue #294 case: viewport breakpoints alone report plenty of room.
  const tokenDance = page.getByRole("button", { name: /TokenDance\s*\d+ 个模型/ });
  await tokenDance.waitFor();

  // Every group-level action, addressed by its accessible name (aria-label = "action vendor",
  // stable across widths). Narrow rows must never hide an action: it keeps its icon (with a
  // tooltip) and sheds only the visible text label. TokenDance, not yet connected, offers
  // its status as the connect button (words at every width: a grey dot alone would not read as
  // a button) and Add model, then the speed test and the group settings — icons at every
  // width, the settings last.
  const actions = [
    { name: "未连接 · 连接 TokenDance", words: "未连接" },
    { name: "添加模型 TokenDance", label: null },
    { name: "测速 TokenDance", label: null },
    { name: "设置 TokenDance", label: null },
  ];
  // The header row: the collapse button sits in its left cluster, beside the group's star.
  const header = tokenDance.locator("xpath=../..");
  // The header's last action is the settings gear, on this group as on every other. A menu's
  // trigger stands inside the box that anchors its panel, so the last item may hold the button.
  const lastAction = await header.evaluate((header) => {
    const last = header.querySelector("div.ml-auto > :last-child");
    const button = last?.matches("button") ? last : last?.querySelector("button");
    return button?.getAttribute("aria-label");
  });
  expect(lastAction, "settings stands last in the header").toBe("设置 TokenDance");

  // The expected label regime is derived from the row's measured width against the @3xl
  // container threshold (48rem) that admits the labels, because how wide the row is at a
  // given viewport depends on the environment's root font size (the sidebar, page padding,
  // viewport breakpoints and the thresholds are all rem-based). A row hugging the threshold
  // (±16px) skips the label assertions; the coverage checks after the sweep guarantee both
  // regimes were exercised anyway.
  const seen = { iconOnly: false, fullyLabeled: false };
  for (const width of [390, 900, 1180, 1280, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    const { rowWidth, rem } = await header.evaluate((header) => {
      // Container queries resolve against the content box, so strip the row's padding.
      const s = getComputedStyle(header);
      return {
        rowWidth: header.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight),
        rem: parseFloat(getComputedStyle(document.documentElement).fontSize),
      };
    });
    const regime = (remThreshold) =>
      Math.abs(rowWidth - remThreshold * rem) <= 16 ? null : rowWidth >= remThreshold * rem;
    const labels = regime(48);
    if (labels === false) seen.iconOnly = true;
    if (labels === true) seen.fullyLabeled = true;

    for (const { name, label, words } of actions) {
      const action = page.getByRole("button", { name, exact: true });
      await expect(action, `${name} reachable @${width}`).toBeVisible();
      await expect(action, `${name} has a tooltip @${width}`).toHaveAttribute("data-tooltip", /.+/);
      if (words !== undefined) {
        await expect(
          action.getByText(words, { exact: true }),
          `${name} words @${width}`,
        ).toBeVisible();
        continue;
      }
      // The glyph's outer <svg>: a theme draws its own icon sets inside it.
      const icon = action.locator("svg").first();
      if (label === null) {
        await expect(icon, `${name} icon shown @${width}`).toBeVisible();
        continue;
      }
      if (labels === null) continue;
      // A labelled action keeps its glyph and adds its words where the row has room.
      const text = action.locator("span", { hasText: label });
      await expect(icon, `${label} icon shown @${width}`).toBeVisible();
      if (labels) {
        await expect(text, `${label} label shown @${width}`).toBeVisible();
      } else {
        await expect(text, `${label} label hidden @${width}`).toBeHidden();
      }
    }
    const metrics = await header.evaluate((header) => {
      const visible = (el) => {
        for (let node = el; node; node = node.parentElement) {
          const s = getComputedStyle(node);
          if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) <= 0.05) {
            return false;
          }
          if (node === header) break;
        }
        return true;
      };
      const textRects = [...header.querySelectorAll("*")]
        .filter(
          (el) =>
            visible(el) &&
            [...el.childNodes].some(
              (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
            ),
        )
        .map((el) => el.getBoundingClientRect())
        .filter((rect) => rect.width > 1 && rect.height > 1);
      let overlaps = 0;
      for (let i = 0; i < textRects.length; i += 1) {
        for (let j = i + 1; j < textRects.length; j += 1) {
          const a = textRects[i];
          const b = textRects[j];
          if (
            Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2
          ) {
            overlaps += 1;
          }
        }
      }
      const providerLabel = header.querySelector("button span");
      return {
        clientWidth: header.clientWidth,
        scrollWidth: header.scrollWidth,
        providerWidth: providerLabel?.getBoundingClientRect().width ?? 0,
        overlaps,
      };
    });

    expect(metrics.scrollWidth, `header @${width} has no overflow`).toBeLessThanOrEqual(
      metrics.clientWidth,
    );
    expect(metrics.providerWidth, `provider label @${width} remains visible`).toBeGreaterThan(0);
    expect(metrics.overlaps, `header @${width} has no overlapping text`).toBe(0);
    const d = await docWidths(page);
    expect(d.scrollWidth, `models page @${width} has no overflow`).toBeLessThanOrEqual(
      d.clientWidth,
    );
  }

  expect(seen.iconOnly, "the sweep exercised the icon-only regime").toBe(true);
  expect(seen.fullyLabeled, "the sweep exercised the fully-labeled regime").toBe(true);
});

test("layout: collapsed rail — order, bilingual tooltips, last conversation", async ({ page }) => {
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

  // --- No sessions yet: the rail renders all 4 entries, "last conversation" disabled ---
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto(`${BASE}/chat`);
  await page.getByRole("button", { name: "Collapse sidebar" }).click();
  const rail = page.locator("aside nav");
  const entries = rail.locator("a, button");
  await expect(entries).toHaveCount(4);
  await expect(rail.getByRole("button", { name: "Last conversation" })).toBeDisabled();

  // --- Order and tooltips (en): aria-label defines the order, and the styled tooltip shows the
  // same copy on hover. Traces has no rail entry — the Trace panel lives in the chat toolbar's
  // panel switcher. ---
  const EN = ["Last conversation", "New chat", "Agents", "App Center"];
  const attrs = (name) =>
    entries.evaluateAll((els, n) => els.map((el) => el.getAttribute(n)), name);
  // An entry on a badge trail appends what is waiting (" · …") to its name. The order is about
  // the names.
  const names = async () => (await attrs("aria-label")).map((label) => label.split(" · ")[0]);
  expect(await names(), "rail order (en)").toEqual(EN);
  // No native title anywhere on the rail: it would open a second, slower tooltip under the
  // styled one, which is the whole reason the styled one exists.
  expect(await attrs("title"), "rail carries no native tooltips (en)").toEqual(EN.map(() => null));
  const tooltip = page.getByTestId("tooltip");
  await rail.getByRole("link", { name: "App Center" }).hover();
  await expect(tooltip, "rail tooltip (en)").toHaveText(/^App Center/);
  await rail.getByRole("button", { name: "Last conversation" }).hover();
  await expect(tooltip, "rail tooltip follows the pointer (en)").toHaveText("Last conversation");

  // --- Three sessions via the API (distinct createdAt, so distinct lastActiveAt — a row starts
  // out last-active at its creation), newest archived: the rail must target the most recently
  // active *non-archived* one ---
  const mkSession = async () => {
    const res = await page.request.post(
      `${BASE}/api/projects/${projectId}/agents/default_agent/sessions`,
      { data: { provider: "custom", modelId: "claude-4-8" } },
    );
    expect(res.ok(), "create session").toBeTruthy();
    return (await res.json()).session.sessionId;
  };
  await mkSession();
  await page.waitForTimeout(25);
  const target = await mkSession();
  await page.waitForTimeout(25);
  const archived = await mkSession();
  const patched = await page.request.patch(`${BASE}/api/sessions/${archived}`, {
    data: { archived: true },
  });
  expect(patched.ok(), "archive newest session").toBeTruthy();
  await page.reload(); // the session store loads on mount; the collapsed state persists via localStorage

  // A click during the fetch window is a graceful no-op (the entry stays enabled while the
  // list loads), so retry click+assert until the store has settled.
  await expect(async () => {
    await rail.getByRole("button", { name: "Last conversation" }).click();
    await expect(page, "last conversation → newest non-archived session").toHaveURL(
      `${BASE}/chat/${target}`,
      { timeout: 1000 },
    );
  }).toPass({ timeout: 15_000 });
  // Active fill = the *unprefixed* bg-fg/7 token, the navigation column's selected wash (the
  // resting state carries hover:bg-fg/7, which a bare substring match would also hit).
  const ACTIVE_FILL = /(^|\s)bg-fg\/7(\s|$)/;
  // On a conversation, the entry lights as "you are here" (any non-draft /chat/:id).
  await expect(rail.getByRole("button", { name: "Last conversation" })).toHaveClass(ACTIVE_FILL);

  // --- New chat enters the draft page and shows the rail's gray active fill there ---
  await rail.getByRole("button", { name: "New chat" }).click();
  await expect(page).toHaveURL(`${BASE}/chat/new`);
  await expect(rail.getByRole("button", { name: "New chat" })).toHaveClass(ACTIVE_FILL);
  // The draft belongs to the new-chat entry: the last-conversation one must not stay lit here.
  await expect(rail.getByRole("button", { name: "Last conversation" })).not.toHaveClass(
    ACTIVE_FILL,
  );

  // --- Page entries navigate and highlight like the pinned nav; the App Center stays lit on a
  // system app it opened ---
  await rail.getByRole("link", { name: "App Center" }).click();
  await expect(page).toHaveURL(`${BASE}/apps`);
  await expect(rail.getByRole("link", { name: "App Center" })).toHaveClass(ACTIVE_FILL);
  await page.locator('li[data-app="system_agent/plugins"] > button').click();
  await expect(page).toHaveURL(`${BASE}/plugins`);
  await expect(rail.getByRole("link", { name: "App Center" })).toHaveClass(ACTIVE_FILL);

  // --- zh: tooltips follow the product-specified wording ---
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.reload();
  await expect(entries).toHaveCount(4);
  const ZH = ["最近一次对话", "新建对话", "智能体", "应用中心"];
  expect(await names(), "rail order (zh)").toEqual(ZH);
  expect(await attrs("title"), "rail carries no native tooltips (zh)").toEqual(ZH.map(() => null));
  await rail.getByRole("link", { name: "应用中心" }).hover();
  await expect(page.getByTestId("tooltip"), "rail tooltip (zh)").toHaveText(/^应用中心/);

  // --- Expand: the rail's top button (localized) restores the pinned sidebar ---
  await page.getByRole("button", { name: "展开侧栏" }).click();
  // The app's sidebar is the first <aside>; the Plugins page open here has one of its own.
  await expect(page.locator("aside").first()).toHaveClass(/w-64/);
  await expect(page.getByRole("button", { name: "收起侧栏" })).toBeVisible();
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

  const menuPanel = page.locator(MENU_PANEL);
  /** Assert the one open menu panel and the page itself stay inside the viewport. */
  const checkPanel = async (name, panel = menuPanel) => {
    await expect(panel, `${name}: menu open`).toHaveCount(1);
    await page.waitForTimeout(200); // let the pop-in scale animation settle before measuring
    const m = await panel.evaluate((el) => {
      const r = el.getBoundingClientRect();
      // A horizontally scrolled ancestor is the old failure mode: the menu's autofocused
      // search box dragged the overflowing panel into view, shoving the page sideways.
      let scrolled = 0;
      for (let p = el.parentElement; p; p = p.parentElement) {
        scrolled = Math.max(scrolled, Math.abs(p.scrollLeft));
      }
      return { left: r.left, right: r.right, vw: window.innerWidth, scrolled };
    });
    expect(m.left, `${name}: panel left edge on-screen`).toBeGreaterThanOrEqual(0);
    expect(m.right, `${name}: panel right edge on-screen`).toBeLessThanOrEqual(m.vw);
    expect(m.scrolled, `${name}: page not scrolled sideways`).toBe(0);
    const d = await docWidths(page);
    expect(d.scrollWidth, `${name}: no horizontal overflow`).toBeLessThanOrEqual(d.clientWidth);
    // On-screen coordinates alone don't prove the panel is *painted*: an ancestor with a
    // non-visible overflow (the composer toolbar scrolls horizontally on phones) clips it
    // while leaving its rect intact. Hit-test a point inside the panel's **visible** area —
    // the rect's intersection with the viewport, since a long menu may legitimately extend
    // past the fold on a page that scrolls.
    await expect(panel, `${name}: panel visible`).toBeInViewport();
    const hit = await panel.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const top = Math.max(r.top, 0);
      const bottom = Math.min(r.bottom, window.innerHeight);
      if (bottom - top < 2) return "no visible area";
      const x = Math.round(Math.max(r.left, 0) + Math.min(r.width / 2, 40));
      const y = Math.round(top + Math.min((bottom - top) / 2, 20));
      const hitEl = document.elementFromPoint(x, y);
      if (!hitEl) return "nothing at the sampled point";
      return el.contains(hitEl) || el === hitEl ? true : `covered by ${hitEl.tagName}`;
    });
    expect(hit, `${name}: panel not clipped by an ancestor`).toBe(true);
  };
  const open = async (label, name) => {
    // The permissions button's name goes on with the mode it stands on.
    await page
      .locator(`button[aria-label="${label}"], button[aria-label^="${label}: "]`)
      .filter({ visible: true })
      .click();
    await checkPanel(name);
  };
  const close = async () => {
    await page.keyboard.press("Escape");
    await expect(menuPanel).toHaveCount(0);
  };

  // Draft page, both common phone widths. The two widths exercise different geometry for the
  // ownership pills below the card: at 375 they wrap onto two rows (workspace pill at the row
  // start), at 390 they share one row (workspace pill anchored mid-screen).
  for (const vp of [
    { width: 375, height: 667 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto(`${BASE}/chat/new`);
    await page.getByPlaceholder(/Type a message/).waitFor();
    // Model / thinking-level buttons stay disabled until models and the agent config load.
    await expect(page.locator('button[aria-label="Choose model"]')).toBeEnabled();
    await expect(page.locator('button[aria-label="Thinking level"]')).toBeEnabled();
    await open("Permissions", `permissions @${vp.width}`);
    await close();
    await open("Skills", `skills @${vp.width}`);
    await close();
    await open("Thinking level", `thinking @${vp.width}`);
    await close();
    // The model picker is a dialog, not a hanging menu: at phone width it fills the screen,
    // with the group rail folded into a chip strip that scrolls inside itself. Checked with
    // the key-less models revealed, the state with the most groups on that strip.
    await page.locator('button[aria-label="Choose model"]').click();
    const picker = page.getByRole("dialog", { name: "Choose model" });
    await expect(picker, `model @${vp.width}: dialog open`).toBeVisible();
    await page.getByRole("button", { name: /without a key/ }).click();
    await page.waitForTimeout(200); // let the pop-in animation settle before measuring
    const box = await picker.boundingBox();
    expect(box.x, `model @${vp.width}: dialog left edge`).toBeLessThanOrEqual(0.5);
    expect(box.width, `model @${vp.width}: dialog full width`).toBeGreaterThanOrEqual(vp.width - 1);
    expect(box.y, `model @${vp.width}: dialog top edge`).toBeLessThanOrEqual(0.5);
    const pd = await docWidths(page);
    expect(pd.scrollWidth, `model @${vp.width}: no horizontal overflow`).toBeLessThanOrEqual(
      pd.clientWidth,
    );
    await page.keyboard.press("Escape");
    await expect(picker).toHaveCount(0);
    // The Agent chooser is a dialog too: a sheet from the foot of the page at phone width.
    await page.locator('button[aria-label="Choose agent"]').click();
    const agents = page.getByRole("dialog", { name: "Choose agent" });
    await checkPanel(`agent @${vp.width}`, agents);
    await page.keyboard.press("Escape");
    await expect(agents).toHaveCount(0);
    // The Workspace chooser is a file browser in a dialog.
    await page.locator('button[aria-label="Workspace"]').filter({ visible: true }).click();
    const folders = page.getByRole("dialog", { name: "Workspace" });
    await checkPanel(`workspace @${vp.width}`, folders);
    await page.keyboard.press("Escape");
    await expect(folders).toHaveCount(0);
  }

  // Session state (bottom-docked composer, menus open upward). The composer toolbar scrolls
  // horizontally at phone widths, so every picker in it must escape that clipping ancestor —
  // checked idle **and** while a Task runs (an always-ask session parks on a pending
  // approval), at the narrowest widths we support.
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
    })
  ).json();
  const sessionPickers = ["Permissions", "Skills", "More input options", "Thinking level"];
  for (const vp of [
    { width: 320, height: 640 },
    { width: 375, height: 667 },
  ]) {
    await page.setViewportSize(vp);
    await page.goto(`${BASE}/chat/${sess.session.sessionId}`);
    await page.getByPlaceholder(/Type a message/).waitFor();
    for (const label of sessionPickers) {
      await open(label, `${label} @session ${vp.width}`);
      await close();
    }
  }

  // Running state: send a message, wait for the pending approval (the run stays running), then
  // re-open every picker. The composer stays enabled for steering, so the row is at its
  // busiest here — this is the state the toolbar overflowed in.
  await page.getByPlaceholder(/Type a message/).fill("Help me set up @theme");
  await page.locator('button[aria-label="Send"]').click();
  await page.getByRole("button", { name: /^Allow$/ }).waitFor();
  // Skills are deliberately locked mid-run; the rest must still open.
  await expect(page.locator('button[aria-label="Skills"]')).toBeDisabled();
  for (const label of ["Permissions", "More input options", "Thinking level"]) {
    await open(label, `${label} @running 375`);
    await close();
  }
  // …and the toolbar itself still fits, with the merged Stop/Send button reachable.
  const running = await docWidths(page);
  expect(running.scrollWidth, "running toolbar: no horizontal overflow").toBeLessThanOrEqual(
    running.clientWidth,
  );
  await expect(page.locator('button[aria-label="Stop"]')).toBeVisible();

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
  const workHeader = page
    .locator("[data-step-view]")
    .filter({ has: page.getByRole("button", { name: "Allow", exact: true }) })
    .locator("[data-group-header]");
  expect(
    await workHeader.evaluate((el) => el.clientHeight),
    "work-group header stays single-line @390",
  ).toBeLessThanOrEqual(40);
  await expect(page.getByRole("button", { name: /^Allow$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Deny$/ })).toBeVisible();
  // The words themselves are rendered — not a glyph with an aria-label.
  await expect(page.getByRole("button", { name: /^Allow$/ })).toHaveText("Allow", {
    useInnerText: true,
  });
  await expect(page.getByRole("button", { name: /^Deny$/ })).toHaveText("Deny", {
    useInnerText: true,
  });
  expect(await textOverlaps(page), "running @390 no overlapping text").toEqual([]);

  // While PENDING the one-line rule yields on purpose: the user must read the whole command
  // before deciding, so below sm the preview wraps in full (pre-wrap, no truncation, the block
  // may grow) instead of clipping.
  const pendingPreview = page.getByText("$ ls -la").first();
  await expect(pendingPreview, "full command shown while pending @390").toBeVisible();
  const pv = await pendingPreview.evaluate((el) => ({
    whiteSpace: getComputedStyle(el).whiteSpace,
    clipped: el.scrollWidth > el.clientWidth + 1,
  }));
  expect(pv.whiteSpace, "pending preview wraps below sm").toBe("pre-wrap");
  expect(pv.clipped, "pending preview not clipped @390").toBe(false);

  // Approve and let the turn finish: the per-reply stats footer must keep to its one fixed
  // line at 390 (it used to wrap its chips onto a clipped second row that painted over the
  // content below). On phones the row is slimmed to FIT: TPS is dropped and cost/elapsed use
  // compact decimals, the hidden-scrollbar sideways scroll remaining only as a fallback; the
  // copy button sits outside the scroll area so it can't scroll out of reach.
  await page.getByRole("button", { name: /^Allow$/ }).click();
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  const footer = page.getByRole("button", { name: "Copy reply" }).first().locator("xpath=..");
  // Below sm the footer is ALWAYS visible at rest (no hover on touch screens — hover-gated
  // opacity meant phones could never see the stats at all); ≥sm keeps the hover reveal, which
  // chat.spec asserts at desktop width.
  await page.mouse.move(0, 0);
  await expect(footer, "stats footer visible at rest @390").toHaveCSS("opacity", "1");
  // The USER message's footer (time + copy, bubble bottom-right) gets the same treatment:
  // always visible below sm, since touch has no hover to reveal it with.
  const userCopy = page.getByRole("button", { name: "Copy message" }).first();
  await expect(userCopy, "user copy button visible at rest @390").toBeVisible();
  await expect(userCopy.locator("xpath=.."), "user footer visible at rest @390").toHaveCSS(
    "opacity",
    "1",
  );
  // Chips at 390: input/output/elapsed shown (no pricing configured -> no cost chip); TPS is
  // deliberately dropped below sm to keep the row inside the width.
  for (const chip of ["Input tokens", "Output tokens", "Elapsed"]) {
    await expect(
      footer.locator(`[data-tooltip="${chip}"]`),
      `${chip} chip present @390`,
    ).toBeVisible();
  }
  await expect(footer.locator('[data-tooltip="Output TPS"]'), "TPS chip in DOM").toHaveCount(1);
  await expect(footer.locator('[data-tooltip="Output TPS"]'), "TPS chip hidden @390").toBeHidden();
  // With TPS dropped and compact decimals the common case FITS at 390 — no sideways scroll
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

  // The decision lives ONLY in the tool row's status mark: "Approved · manual" on its
  // title/aria-label, zero visible decision text on the row, and the header stays one line. The
  // default theme draws no mark on a settled step, only on a failed one (the denial below).
  await page.locator("button[aria-expanded]").filter({ hasText: "Done" }).last().click();
  const decided = page.locator('[aria-label="Approved · manual"]').first();
  const toolHeader = page.locator("button[aria-expanded]", { has: decided }).first();
  await expect(toolHeader, "the tool row carries the decision @390").toBeVisible();
  await expect(
    toolHeader.getByText(/Approved|Denied/).filter({ visible: true }),
    "no visible decision text on the card",
  ).toHaveCount(0);
  expect(
    await toolHeader.evaluate((el) => el.clientHeight),
    "tool-card header stays single-line @390",
  ).toBeLessThanOrEqual(40);
  // Measure the reply once it is whole. While it fades in, each new stretch of text is a box of
  // its own, and the box of one that wraps spans two lines, over its neighbours' words.
  await expect(page.getByRole("link", { name: /descriptive-file-name-v3\.html$/ })).toBeVisible();
  await expect(
    page.locator(
      '.ui-stream[data-state="streaming"], .ui-stream[data-settling], .ui-stream [data-arrive]',
    ),
  ).toHaveCount(0);
  expect(await textOverlaps(page), "finished @390 no overlapping text").toEqual([]);

  // A DENIED call must state its outcome once, not twice: the deny path itself reports
  // status "aborted", so the left status icon alone carries "Denied · manual"
  // (title/aria-label) and the redundant "aborted" badge is dropped. Fresh session: the mock
  // answers with plain text once any tool_result exists in the history.
  const sess2 = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/default_agent/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
    })
  ).json();
  await page.goto(`${BASE}/chat/${sess2.session.sessionId}`);
  await page.getByPlaceholder(/Type a message/).fill("Help me check the directory");
  await page.locator('button[aria-label="Send"]').click();
  await page.getByRole("button", { name: /^Deny$/ }).click();
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  await page.locator("button[aria-expanded]").filter({ hasText: "Done" }).last().click();
  const denied = page.locator('[aria-label="Denied · manual"]').first();
  await expect(denied, "status icon carries the denial @390").toBeVisible();
  const deniedHeader = page.locator("button[aria-expanded]", { has: denied }).first();
  await expect(
    deniedHeader.getByText("aborted"),
    "no duplicate aborted badge on a denied call",
  ).toHaveCount(0);
  expect(
    await deniedHeader.evaluate((el) => el.clientHeight),
    "denied card header stays single-line @390",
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
  // devtools. The nav now scrolls with the session list, and the collapsed rail scrolls its
  // icons the same way, so both states shrink to nothing instead of pushing the page out.
  const railToggle = page.getByRole("button", { name: "收起侧栏" });
  for (const height of [420, 320, 240]) {
    await page.setViewportSize({ width: 1440, height });
    await page.goto(`${BASE}/chat`);
    await page.waitForTimeout(900);
    expect(await grewBy(page), `pinned sidebar @${height}`).toBe(0);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${BASE}/chat`);
  await railToggle.click();
  for (const height of [420, 320, 240]) {
    await page.setViewportSize({ width: 1440, height });
    await page.waitForTimeout(700);
    expect(await grewBy(page), `collapsed rail @${height}`).toBe(0);
  }
});

test("layout: login — blank start, non-crossing traces, lang/theme controls", async ({ page }) => {
  await page.goto(`${BASE}/login`);
  await page.getByRole("heading", { name: "PenguinHarness" }).waitFor();

  // The only graphic on screen is the brand penguin logo above the form, in one of its two files
  // (light and dark); the background still has only the trace animation.
  const shownImages = page.locator("img").filter({ visible: true });
  await expect(shownImages).toHaveCount(1);
  await expect(shownImages).toHaveAttribute("src", /penguin/);

  // Asserting the mechanism behind the blank first paint: every trace's delay is non-negative
  // (no line is mid-animation on the first frame), and the base state (style before the
  // animation starts) is fully hidden — temporarily disable the animation to read the base
  // state, then restore it.
  const delays = await page.evaluate(() =>
    [...document.querySelectorAll(".login-trace")].map((el) =>
      parseFloat(getComputedStyle(el).animationDelay),
    ),
  );
  expect(delays.length, "traces rendered").toBeGreaterThanOrEqual(6);
  for (const d0 of delays) expect(d0, "non-negative delay").toBeGreaterThanOrEqual(0);
  const base = await page.evaluate(() => {
    const el = document.querySelector(".login-trace");
    el.style.animation = "none";
    const s = getComputedStyle(el);
    const r = { opacity: parseFloat(s.opacity), dashoffset: parseFloat(s.strokeDashoffset) };
    el.style.animation = "";
    return r;
  });
  expect(base.opacity, "pre-animation base state hidden").toBe(0);
  expect(base.dashoffset, "pre-animation base state undrawn").toBe(1);

  // No two trace segments cross or touch (judged by zero gap between bounding boxes; excludes a fork sharing an endpoint with its parent line).
  const touching = await page.evaluate(() => {
    const segs = [];
    document.querySelectorAll(".login-trace").forEach((p) => {
      const n = (p.getAttribute("d")?.match(/-?\d+(?:\.\d+)?/g) ?? []).map(Number);
      for (let i = 0; i + 3 < n.length; i += 2) {
        segs.push({ x1: n[i], y1: n[i + 1], x2: n[i + 2], y2: n[i + 3] });
      }
    });
    const ends = (s) => [
      [s.x1, s.y1],
      [s.x2, s.y2],
    ];
    let bad = 0;
    for (let i = 0; i < segs.length; i += 1) {
      for (let j = i + 1; j < segs.length; j += 1) {
        const a = segs[i];
        const b = segs[j];
        if (ends(a).some(([x, y]) => ends(b).some(([u, v]) => x === u && y === v))) continue;
        if (
          Math.min(a.x1, a.x2) <= Math.max(b.x1, b.x2) &&
          Math.max(a.x1, a.x2) >= Math.min(b.x1, b.x2) &&
          Math.min(a.y1, a.y2) <= Math.max(b.y1, b.y2) &&
          Math.max(a.y1, a.y2) >= Math.min(b.y1, b.y2)
        ) {
          bad += 1;
        }
      }
    }
    return bad;
  });
  expect(touching, "no crossing or touching trace segments").toBe(0);

  // Traces grow in after load: after a short wait, some trace should have entered its visible segment.
  await page.waitForTimeout(2600);
  const maxOpacity = await page.evaluate(() =>
    Math.max(
      ...[...document.querySelectorAll(".login-trace")].map((el) =>
        parseFloat(getComputedStyle(el).opacity),
      ),
    ),
  );
  expect(maxOpacity, "traces grow in after load").toBeGreaterThan(0.5);

  // The English language option sits left of 中文 (asserted by geometric position); switching takes effect immediately (headless defaults to the en environment).
  const enBtn = page.getByRole("button", { name: "English", exact: true });
  const zhBtn = page.getByRole("button", { name: "中文", exact: true });
  const [enBox, zhBox] = [await enBtn.boundingBox(), await zhBtn.boundingBox()];
  expect(enBox.x, "English left of 中文").toBeLessThan(zhBox.x);
  await zhBtn.click();
  await expect(page.getByRole("button", { name: "登录" })).toBeVisible();
  await page.getByRole("button", { name: "English", exact: true }).click();
  await expect(page.getByRole("button", { name: "Sign in" })).toBeVisible();

  // Theme toggle: Dark adds html.dark, Light removes it.
  await page.getByRole("button", { name: "Dark", exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByRole("button", { name: "Light", exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});
