/**
 * Company mode, end to end through the browser with the mock LLM: switch modes, create the
 * marketplace organization from the switcher, land on the CEO's desk conversation (its
 * initialization run is answered by the mock), find the CEO on the org chart and a ticket on
 * the board, open a desk from the sidebar's 工位 group and another from the org chart, work the
 * board — a card opens its ticket and its bookmark reopens it after a reload, a mouse drag
 * onto another column moves it, and a
 * ticket session opened from the dialog stays on screen and joins the sidebar's 临时 group,
 * which survives a reload and empties only through its ✕ and its 全部关闭 — then work in the
 * channels — post in the all-hands channel and see the mention reach the CEO's
 * desk as an `[org_trigger]` work run, create a channel, invite the CEO into it, and post a
 * mention there — and finally check that development mode lists none of the organization's
 * own sessions. The desk row's run mark is checked on both sides of the initialization run:
 * it turns itself off when the run ends, which no server event announces.
 *
 * Company mode is off on a fresh server, so the spec turns the admin master switch on through
 * /api/admin/settings before it signs in as the board member — without it there is no mode
 * switch to click and every organization route answers 404.
 */
import { test, expect, request } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login, provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
// Unique per run: the organization and the persisted work mode belong to the user, so a rerun
// against the same data root must start from a fresh one.
const U = `boardmember_${Date.now().toString(36)}`;
const P = "password123";
const ORG = "marketplace";
// "slow text test" makes the mock stream its answer for ~8 s, so the page can be checked
// while the CEO's initialization run is still in flight.
const MISSION =
  "slow text test: 做一个 DeepSeek Harness 插件 Marketplace，通过社交媒体和 SEO 把搜索排名做到前三，靠首页限时置顶曝光位盈利。";

/** The admin master switch, off by default: turned on server-wide before the flow starts. */
async function enableCompanyMode() {
  const adminCtx = await request.newContext();
  try {
    await login(adminCtx, ADMIN_ID, ADMIN_PASSWORD);
    const res = await adminCtx.put(`${BASE}/api/admin/settings`, { data: { companyMode: true } });
    if (!res.ok()) {
      throw new Error(`enable company mode failed: ${res.status()} ${await res.text()}`);
    }
  } finally {
    await adminCtx.dispose();
  }
}

test("company mode: create the organization, meet the CEO, see the board and the chat work", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await enableCompanyMode();
  await provisionAndLogin(page.request, U, P);
  const project = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0];
  const projectId = project.projectId;
  const api = (path) => `${BASE}/api/projects/${projectId}${path}`;

  // A model that talks to the mock, so the CEO's desk can actually run its initialization.
  const put = await page.request.put(api("/models"), {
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

  await page.goto("/");
  await expect(page.getByText("General Agent").first()).toBeVisible();

  // The work mode is a choice in the menu of the switcher at the sidebar's head, which names the
  // Project here and the organization in company mode.
  const switcherMenu = () =>
    page.locator('aside [data-sidebar="header"] button[aria-haspopup="menu"]').first().click();
  await switcherMenu();
  // The option's accessible name carries the beta tag as a suffix ("公司 · 内测版").
  await page.getByRole("menuitemradio", { name: /^公司/ }).click();
  await expect(page).toHaveURL(/\/org/);
  // With no organization yet, the landing page offers creation directly (the switcher does too).
  await page.getByRole("button", { name: "新建组织", exact: true }).first().click();

  // The modal is a headed card; its fields are named by their labels (hint text included).
  await expect(page.getByRole("heading", { name: "新建组织" })).toBeVisible();
  // The id is made from the name; this one is written, under Details.
  await page.getByRole("button", { name: "详细", exact: true }).click();
  await page.getByRole("textbox", { name: /^组织 id/ }).fill(ORG);
  await page.getByRole("textbox", { name: /^显示名/ }).fill("Plugin Marketplace");
  await page.getByRole("textbox", { name: /^使命/ }).fill(MISSION);
  // The CEO's budget is the whole company's, and the dialog offers the default it would send.
  // $100, which a Chinese page counts in ¥.
  await expect(page.getByRole("textbox", { name: /^CEO 预算/ })).toHaveValue("700");
  await page.getByRole("button", { name: "创建", exact: true }).click();

  // Creation opens the CEO's desk conversation: an ordinary chat page that renders while the
  // initialization run is still streaming (the trigger banner and the live state appear at
  // once, not after the run ends).
  await expect(page).toHaveURL(/\/chat\/session-/, { timeout: 30_000 });
  await expect(page.getByText(/组织触发\s*marketplace/).first()).toBeVisible({ timeout: 3_000 });
  const detail = await (await page.request.get(api(`/organizations/${ORG}`))).json();
  expect(detail.employeeCount).toBe(1);
  expect(detail.ceoDeskSessionId).toBeTruthy();
  expect(page.url()).toContain(detail.ceoDeskSessionId);
  const agents = (await (await page.request.get(api("/agents"))).json()).agents;
  expect(agents.some((a) => a.agentId === `${ORG}_ceo`)).toBe(true);

  // The initialization run reached the desk as an [org_trigger] input the mock answered.
  await expect
    .poll(
      async () => {
        const res = await page.request.get(
          `${BASE}/api/sessions/${detail.ceoDeskSessionId}/messages`,
        );
        const text = await res.text();
        return text.includes("[org_trigger]") && text.includes("kind: init");
      },
      { timeout: 30_000 },
    )
    .toBe(true);

  // The org chart shows the CEO by its display name.
  await page.goto(`/org/${projectId}/${ORG}/chart`);
  await expect(page.getByText("Plugin Marketplace CEO").first()).toBeVisible();

  // The sidebar lists the organization itself under its channels: a 工位 row per employee.
  // Opening one renders the ordinary conversation view with the company sidebar around it,
  // and the sidebar marks the desk that is open.
  const sidebar = page.getByRole("complementary");
  // A desk's row says who sits there and as what, its group's label how many there are.
  const ceoDeskRow = sidebar.getByRole("button", { name: /^Plugin Marketplace CEO CEO/ });
  const desksHeader = (n) => sidebar.getByRole("button", { name: `工位 ${n}`, exact: true });
  await expect(desksHeader(1)).toBeVisible();
  await ceoDeskRow.click();
  await expect(page).toHaveURL(new RegExp(`/chat/${detail.ceoDeskSessionId}$`));
  await expect(page.getByText(/组织触发\s*marketplace/).first()).toBeVisible();
  await expect(sidebar.getByRole("link", { name: /^全员频道/ })).toBeVisible();
  await expect(ceoDeskRow).toHaveAttribute("aria-current", "true");

  // The desk row's run mark is live. Nothing on the wire says a run ENDED — the organization's
  // session snapshot is re-read when a run is dispatched and when a ticket moves, and neither
  // happens here — so the row takes its state from the session list's own status. Once the
  // mock's answer has landed the row says nothing at all, and the composer is back to taking
  // an ordinary message rather than steering a run in flight.
  await expect(page.getByText("chunk-40").first()).toBeVisible({ timeout: 30_000 });
  await expect(ceoDeskRow).toHaveAttribute("aria-label", "Plugin Marketplace CEO CEO");
  await expect(page.getByPlaceholder(/输入消息/)).toBeEnabled();

  // A desk opened from the org chart renders too: the routed Session is not in the
  // development list at all, so the page has to resolve it by id (the batch-3 regression).
  const hired = await page.request.post(api(`/organizations/${ORG}/employees`), {
    data: {
      newAgent: { agentId: `${ORG}_dev`, name: "Dana Dev" },
      title: "站点工程师",
      reportsTo: `${ORG}_ceo`,
      duties: "把站点从零搭到上线",
    },
  });
  expect(hired.ok(), "hire").toBeTruthy();
  await page.goto(`/org/${projectId}/${ORG}/chart`);
  // The chart fits whatever width the page has: nobody is cut off, nothing scrolls sideways.
  // In a page of its own: one that was resized no longer drags text, which this walk does later.
  const narrow = await page.context().newPage();
  await narrow.goto(`/org/${projectId}/${ORG}/chart`);
  for (const width of [1440, 1000, 700, 390]) {
    await narrow.setViewportSize({ width, height: 800 });
    await expect(narrow.locator(`[data-org-person="${ORG}_dev"]`)).toBeVisible();
    await expect
      .poll(
        () =>
          narrow.evaluate(() => {
            const chart = document.querySelector("[data-slot=org-chart]").getBoundingClientRect();
            const people = [...document.querySelectorAll("[data-org-person]")];
            const outside = people.filter((person) => {
              const box = person.getBoundingClientRect();
              return box.width < 100 || box.left < chart.left - 1 || box.right > chart.right + 1;
            });
            return [
              people.length,
              outside.length,
              document.documentElement.scrollWidth > innerWidth,
            ];
          }),
        { message: `everybody inside the page at ${width}px` },
      )
      .toEqual([2, 0, false]);
  }
  await narrow.close();
  // Hiring starts from the bar and asks for a name; whom the newcomer reports to is a detail.
  await page.getByRole("button", { name: "招募员工" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "名字" })).toBeFocused();
  await page.getByRole("dialog").getByRole("button", { name: "详细", exact: true }).click();
  await expect(page.getByRole("dialog").getByLabel("上级")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // A person opens with a click, and the desk is the main thing there.
  await page.locator(`[data-org-person="${ORG}_dev"]`).click();
  await page.getByRole("dialog").getByRole("button", { name: "打开工位会话" }).click();
  await expect(page).toHaveURL(/\/chat\/session-/);
  await expect(page.getByText("Dana Dev 的工位").first()).toBeVisible();
  await expect(sidebar.getByRole("button", { name: /^Dana Dev 站点工程师/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(desksHeader(2)).toBeVisible();

  // A ticket filed against the CEO shows on the board in the proposed column.
  const created = await page.request.post(api(`/organizations/${ORG}/tickets`), {
    data: {
      title: "Build the marketplace site",
      goal: "A site that lists DeepSeek Harness plugins with search and a featured row.",
      owner: `agent:${ORG}_ceo`,
      priority: "P1",
    },
  });
  expect(created.ok(), "create ticket").toBeTruthy();
  const ticket = await created.json();
  expect(ticket.status).toBe("proposed");
  expect(ticket.ticketId).toMatch(/^ticket-\d{4}-\d{2}-\d{2}-build-the-marketplace-site$/);
  await page.goto(`/org/${projectId}/${ORG}/tickets`);
  await expect(page.getByText("Build the marketplace site").first()).toBeVisible();

  // A click anywhere on a card opens its ticket in place.
  const board = `/org/${projectId}/${ORG}/tickets`;
  const card = (title) => page.locator("[data-ticket-card]", { hasText: title }).first();
  await card("Build the marketplace site").click();
  const siteDialog = page.getByRole("dialog", { name: "Build the marketplace site" });
  await expect(siteDialog).toBeVisible();
  await expect(page).toHaveURL((url) => url.searchParams.get("ticket") === ticket.ticketId);
  await page.reload();
  await expect(siteDialog.getByText(ticket.ticketId, { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(siteDialog).toHaveCount(0);

  // A mouse drag onto another column lifts the card as soon as it moves; letting go moves the
  // ticket at once, and the notice takes it back.
  const inColumn = (status, title) =>
    page.locator(`[data-ticket-column="${status}"]`).getByText(title);
  const from = await card("Build the marketplace site").boundingBox();
  const to = await page.locator('[data-ticket-column="in_progress"]').boundingBox();
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // Near the column's top rather than its middle: a tall column can end below the viewport.
  await page.mouse.move(to.x + to.width / 2, to.y + Math.min(20, to.height / 2), { steps: 12 });
  await expect(page.locator('[data-ticket-column="in_progress"]')).toHaveAttribute(
    "data-drop",
    "over",
  );
  await page.mouse.up();
  await expect(inColumn("in_progress", "Build the marketplace site")).toBeVisible();
  await page.getByRole("button", { name: /^撤销/ }).click();
  await expect(inColumn("proposed", "Build the marketplace site")).toBeVisible();

  // The same move without a drag: the card's own menu.
  await card("Build the marketplace site").click({ button: "right" });
  await page.getByRole("menuitem", { name: "进行中", exact: true }).click();
  await expect(inColumn("in_progress", "Build the marketplace site")).toBeVisible();
  await expect
    .poll(async () => {
      const now = await page.request.get(api(`/organizations/${ORG}/tickets/${ticket.ticketId}`));
      return (await now.json()).status;
    })
    .toBe("in_progress");

  // A ticket that waits for the reader says its reason, stands first and can be asked for.
  const asked = await page.request.post(api(`/organizations/${ORG}/tickets`), {
    data: { title: "Pick the site's name", owner: ticket.owner, priority: "P2" },
  });
  expect(asked.ok(), "create the asking ticket").toBeTruthy();
  const { ticketId: askedId } = await asked.json();
  const { user } = await (await page.request.get("/api/me")).json();
  const block = await page.request.post(api(`/organizations/${ORG}/tickets/${askedId}/block`), {
    data: { reason: "Two names are left, choose one", by: `user:${user.userId}` },
  });
  expect(block.ok(), "block the asking ticket").toBeTruthy();
  // The choices stand above the columns from the first drawing on, so nothing moves when the
  // tickets come: every place a column's top and a choice had, from another page to the cards.
  await page.addInitScript(() => {
    const places = (window.boardPlaces = []);
    let last = "";
    new MutationObserver(() => {
      const column = document.querySelector("[data-ticket-column]");
      // Hidden until the company is known: nobody sees that one.
      if (column === null || column.getClientRects().length === 0) return;
      const at = (el) => {
        const { left, top } = el.getBoundingClientRect();
        return [Math.round(left), Math.round(top)];
      };
      const place = {
        waiting: column.getAttribute("aria-busy") === "true",
        columns: at(column)[1],
        choices: [...document.querySelectorAll("main [role=radio]")].map(at),
      };
      if (JSON.stringify(place) !== last) places.push(place);
      last = JSON.stringify(place);
    }).observe(document, { childList: true, subtree: true, attributes: true });
  });
  await page.reload();
  await expect(card("Pick the site's name")).toContainText("Two names are left, choose one");
  await sidebar.getByText("概览", { exact: true }).click();
  await expect(page.locator("[data-ticket-column]")).toHaveCount(0);
  await page.evaluate(() => window.boardPlaces.splice(0));
  await sidebar.getByText("工单", { exact: true }).click();
  await expect(card("Pick the site's name")).toContainText("Two names are left, choose one");
  const places = await page.evaluate(() => window.boardPlaces);
  const [before, after] = [places.find((p) => p.waiting), places.at(-1)];
  expect(before, "the board was drawn before its tickets").toBeDefined();
  expect(after.waiting).toBe(false);
  expect({ columns: before.columns, choices: before.choices }).toEqual({
    columns: after.columns,
    choices: after.choices,
  });
  expect(after.choices).toHaveLength(4);
  expect(new Set(after.choices.map(([, top]) => top)).size, "the choices stand in one row").toBe(1);
  await page.getByRole("radio", { name: /^被阻塞/ }).click();
  await expect(page.locator("[data-ticket-card]")).toHaveCount(1);
  await page.getByRole("radio", { name: /^全部/ }).click();
  await expect(card("Build the marketplace site")).toBeVisible();

  // A ticket session opened from the dialog lands on its conversation and STAYS there: the
  // board, still mounted while the router commits the new location, must not write its
  // `?ticket=` query back over the conversation's history entry.
  const startSession = async (ticketId) => {
    const res = await page.request.post(api(`/organizations/${ORG}/tickets/${ticketId}/start`), {
      data: { message: "Pick this up." },
    });
    expect(res.ok(), "start ticket session").toBeTruthy();
    return (await res.json()).sessionId;
  };
  const openFromTicket = async (title, sessionId) => {
    await page.goto(board);
    await card(title).click();
    const dialog = page.getByRole("dialog", { name: title });
    await dialog.getByRole("button", { name: /^关联工单会话/ }).click();
    // Each ticket here has one conversation; its row's title opens it.
    await dialog.getByRole("button", { name: `${title} #1`, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`/chat/${sessionId}$`));
    await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
    expect(new URL(page.url()).pathname).toBe(`/chat/${sessionId}`);
  };
  const siteSession = await startSession(ticket.ticketId);
  await openFromTicket("Build the marketplace site", siteSession);

  // It joins the 临时 group below 工位, marked as the session on screen, and a reload keeps it.
  const tempHeader = (n) => sidebar.getByRole("button", { name: `临时 ${n}`, exact: true });
  const anyTempHeader = sidebar.getByRole("button", { name: /^临时/ });
  const removeRow = sidebar.getByRole("button", { name: "从「临时」中移除" });
  await expect(tempHeader(1)).toBeVisible();
  const desksTop = (await desksHeader(2).boundingBox()).y;
  expect((await tempHeader(1).boundingBox()).y).toBeGreaterThan(desksTop);
  await expect(sidebar.locator('li button[aria-current="true"]')).toHaveCount(1);
  await page.reload();
  await expect(tempHeader(1)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/chat/${siteSession}$`));

  // A second one goes on top. Its ✕ removes only its row, even while it is on screen: the
  // page stays on the conversation and the other entry stays listed.
  const launch = await page.request.post(api(`/organizations/${ORG}/tickets`), {
    data: { title: "Write the launch post", goal: "Announce the site.", owner: `agent:${ORG}_ceo` },
  });
  expect(launch.ok(), "create second ticket").toBeTruthy();
  const launchSession = await startSession((await launch.json()).ticketId);
  await openFromTicket("Write the launch post", launchSession);
  await expect(tempHeader(2)).toBeVisible();
  await removeRow.first().click();
  await expect(tempHeader(1)).toBeVisible();
  await expect(sidebar.locator('li button[aria-current="true"]')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/chat/${launchSession}$`));

  // 全部关闭 empties the group in one click, with no confirmation, and it stays empty.
  await openFromTicket("Write the launch post", launchSession);
  await expect(tempHeader(2)).toBeVisible();
  await sidebar.getByRole("button", { name: "全部关闭", exact: true }).click();
  await expect(anyTempHeader).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/chat/${launchSession}$`));
  await page.reload();
  await expect(desksHeader(2)).toBeVisible();
  // Read once the conversation is there: until then nothing could have listed it again.
  await expect(page.getByPlaceholder(/输入消息/)).toBeVisible();
  await expect(anyTempHeader).toHaveCount(0);

  // An organization opens on its overview; its channels are the sidebar's own list, where
  // development mode lists conversations, with the all-hands channel pinned at its top.
  await page.goto(`/org/${projectId}/${ORG}`);
  await expect(page).toHaveURL(/\/overview$/);
  await page
    .getByRole("link", { name: /^全员频道/ })
    .first()
    .click();
  await expect(page).toHaveURL(/channels\/default_channel/);
  await expect(page.getByRole("heading", { name: /全员频道/ })).toBeVisible();

  // A mention typed in the all-hands channel lands on the CEO's desk as a mention work run.
  const input = page.getByRole("textbox", { name: /^发消息到 #/ });
  await expect(input).toBeVisible();
  await input.fill(`@${ORG}_ceo 先把站点搭起来，验收标准写在工单里。`);
  await input.press("Enter");
  await expect(page.getByText("先把站点搭起来").first()).toBeVisible();
  await expect
    .poll(
      async () => {
        const res = await page.request.get(
          `${BASE}/api/sessions/${detail.ceoDeskSessionId}/messages`,
        );
        return (await res.text()).includes("kind: mention");
      },
      { timeout: 30_000 },
    )
    .toBe(true);

  // A mention picked from the @ menu shows the CEO's name in the box, tinted by the layer
  // behind it, and still goes out as the id. It is one block: the arrow keys step over it,
  // Shift+arrow selects all of it, Backspace at its end takes all of it and Ctrl+Z brings it
  // back tinted, and a cut pasted elsewhere in the box, or a drag to another spot, leaves it
  // a mention.
  const NAME = "@Plugin Marketplace CEO";
  const LEAD = " 请看信息架构 ";
  const tint = page.locator("[data-mention]");
  const selection = () => input.evaluate((el) => [el.selectionStart, el.selectionEnd]);
  await input.pressSequentially("@Plug");
  await expect(page.getByRole("option", { name: /Plugin Marketplace CEO/ })).toBeVisible();
  await input.press("Enter");
  await expect(input).toHaveValue(`${NAME} `);
  await expect(tint).toHaveText(NAME);
  await input.press("Backspace"); // the pick's trailing space
  await expect(input).toHaveValue(NAME);
  await input.press("ArrowLeft");
  await expect.poll(selection).toEqual([0, 0]);
  await input.press("ArrowRight");
  await expect.poll(selection).toEqual([NAME.length, NAME.length]);
  await input.press("Shift+ArrowLeft");
  await expect.poll(selection).toEqual([0, NAME.length]);
  await input.press("ArrowRight");
  await expect.poll(selection).toEqual([NAME.length, NAME.length]);
  await input.press("Backspace");
  await expect(input).toHaveValue("");
  await expect(tint).toHaveCount(0);
  await input.press("ControlOrMeta+z");
  await expect(input).toHaveValue(NAME);
  await expect(tint).toHaveText(NAME);

  await input.press("End");
  await input.pressSequentially(LEAD.trimEnd());
  await input.press("Home");
  await input.press("Shift+ArrowRight");
  await expect.poll(selection).toEqual([0, NAME.length]);
  await input.press("ControlOrMeta+x");
  await expect(input).toHaveValue(LEAD.trimEnd());
  await expect(tint).toHaveCount(0);
  await input.press("End");
  await input.pressSequentially(" ");
  await input.press("ControlOrMeta+v");
  await expect(input).toHaveValue(`${LEAD}${NAME}`);
  await expect(tint).toHaveText(NAME);

  // Dragged by its name back in front of the sentence: the box deletes it, then drops it.
  await input.press("Shift+ArrowLeft");
  await expect.poll(selection).toEqual([LEAD.length, LEAD.length + NAME.length]);
  const grab = await tint.boundingBox();
  const field = await input.boundingBox();
  const line = grab.y + grab.height / 2;
  await page.mouse.move(grab.x + grab.width / 2, line);
  await page.mouse.down();
  // A Mac takes a press on selected text for a drag only after a short hold.
  await page.waitForTimeout(400);
  await page.mouse.move(field.x + 4, line, { steps: 8 });
  await page.mouse.up();
  // A Mac takes the space beside a moved word along with it.
  await expect(input).toHaveValue(new RegExp(`^${NAME}${LEAD.trimEnd()} ?$`));
  await expect(tint).toHaveText(NAME);
  await input.press("Enter");
  await expect(input).toHaveValue("");
  await expect
    .poll(async () => {
      const day = await (
        await page.request.get(api(`/organizations/${ORG}/channels/default_channel/messages`))
      ).json();
      return day.messages.find((m) => m.text === `@${ORG}_ceo${LEAD.trimEnd()}`)?.mentions;
    })
    .toEqual([`agent:${ORG}_ceo`]);

  // A new channel: created from the channel list header's own "+", the dialog validates the
  // id here, the sidebar gains a row, and the view opens on it.
  await page.getByRole("button", { name: "新建频道", exact: true }).first().click();
  await expect(page.getByRole("heading", { name: "新建频道" })).toBeVisible();
  await page.getByRole("textbox", { name: /^显示名/ }).fill("Site launch");
  // The id is made from the name; this one is written, under Details.
  await page.getByRole("button", { name: "详细", exact: true }).click();
  await page.getByRole("textbox", { name: /^频道 id/ }).fill("site");
  await page.getByRole("textbox", { name: /^主题/ }).fill("站点从零到上线的一切");
  await page.getByRole("button", { name: "创建", exact: true }).click();
  await expect(page).toHaveURL(/channels\/site/);
  await expect(page.getByRole("heading", { name: /Site launch/ })).toBeVisible();
  await expect(page.getByRole("link", { name: /^Site launch/ })).toBeVisible();

  // Inviting the CEO: only then does an @ in this channel reach it (the server refuses a
  // mention that leaves the channel's membership).
  await page.getByRole("button", { name: "邀请", exact: true }).click();
  // Scoped to the picker: the sidebar's 工位 group carries the CEO's name too.
  const invite = page.getByRole("dialog", { name: "邀请到频道" });
  await invite.getByRole("combobox", { name: "搜索员工或成员" }).fill("ceo");
  await invite.getByRole("option", { name: /Plugin Marketplace CEO/ }).click();
  await expect(page.getByText("已邀请").first()).toBeVisible();

  // …and the mention posts, appears in this channel's stream, and reaches the desk.
  const siteInput = page.getByRole("textbox", { name: /^发消息到 #/ });
  await siteInput.fill(`@${ORG}_ceo 站点频道成立，先出一版信息架构。`);
  await siteInput.press("Enter");
  await expect(page.getByText("站点频道成立").first()).toBeVisible();
  // The text can be seen in the message box too, so the server is asked until it has it.
  await expect
    .poll(async () => {
      const day = await (
        await page.request.get(api(`/organizations/${ORG}/channels/site/messages`))
      ).json();
      return day.messages.find((m) => m.text.includes("站点频道成立"))?.mentions;
    })
    .toContain(`agent:${ORG}_ceo`);

  // An unsent draft stays with its channel: leaving does not lose it, another channel does not
  // inherit it, a reload keeps it, and sending is what ends it.
  await siteInput.fill("还没写完的一句");
  await page
    .getByRole("link", { name: /^全员频道/ })
    .first()
    .click();
  await expect(page).toHaveURL(/channels\/default_channel/);
  await expect(page.getByRole("textbox", { name: /^发消息到 #/ })).toHaveValue("");
  await page.getByRole("link", { name: /^Site launch/ }).click();
  await expect(page).toHaveURL(/channels\/site/);
  await expect(page.getByRole("textbox", { name: /^发消息到 #/ })).toHaveValue("还没写完的一句");
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^发消息到 #/ })).toHaveValue("还没写完的一句");
  await page.getByRole("textbox", { name: /^发消息到 #/ }).press("Enter");
  await expect(page.getByText("还没写完的一句").first()).toBeVisible();
  await expect(page.getByRole("textbox", { name: /^发消息到 #/ })).toHaveValue("");
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^发消息到 #/ })).toHaveValue("");

  // The overview shows the organization, its mission on screen.
  await page.goto(`/org/${projectId}/${ORG}/overview`);
  await expect(page.getByText("Plugin Marketplace").first()).toBeVisible();

  // Switching back to development mode from an organization page takes effect at once: the
  // development sidebar (with its new-chat entry) replaces the company one.
  await switcherMenu();
  await page.getByRole("menuitemradio", { name: /^开发/ }).click();
  await expect(page.getByRole("button", { name: "新建对话" }).first()).toBeVisible({
    timeout: 5_000,
  });
  await expect(page).not.toHaveURL(/\/org\//);
  // …and it lists the user's own conversations only: the organization's desks are the
  // company sidebar's rows, and the old 「组织」 folder is gone with them.
  await expect(sidebar.getByText(/Dana Dev/)).toHaveCount(0);
  await expect(sidebar.getByText(/^(组织|工位|临时)( \d+)?$/)).toHaveCount(0);
  const overview = await (await page.request.get(api(`/organizations/${ORG}`))).json();
  // The launch post, and the ticket that asked for a name.
  expect(overview.board.proposed).toBe(2);
  expect(overview.board.in_progress).toBe(1);
  expect(overview.openTickets).toBe(3);
});
