/**
 * A fresh Project can run a tool with manual approval and report its cost and Trace.
 * The reader can inspect the completed tool, copy both messages, preview a generated
 * file, customize the appearance, and manage chats. A revoked session returns to login.
 */
import { test, expect } from "@playwright/test";
import { setAccountPrefs } from "./account-prefs.mjs";
import { provisionAndLogin } from "./auth.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const U = "e2euser";
const P = "password123";

test("chat + tool approval + stats/cost/copy + traces + files", async ({ page }) => {
  // --- seed via API (cookies land in the browser context) ---
  await provisionAndLogin(page.request, U, P);
  // Primer shows the approval status icon even on successful tools.
  await setAccountPrefs(page.request, { themeId: "github" });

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
          pricing: { cacheRead: 1, cacheWrite: 5, output: 10 },
        },
      ],
    },
  });
  expect(put.ok(), "put models").toBeTruthy();

  const agents = await (await page.request.get(`${BASE}/api/projects/${projectId}/agents`)).json();
  // The system Agent hosts apps. Only the default Agent takes conversations in a fresh Project.
  const agentId = "default_agent";
  expect(agents.agents.filter((a) => !a.system).map((a) => a.agentId)).toEqual([agentId]);

  // Approval defaults to allow-all; this test verifies the manual approval flow, so specify always-ask explicitly.
  const sess = await (
    await page.request.post(`${BASE}/api/projects/${projectId}/agents/${agentId}/sessions`, {
      data: { provider: "custom", modelId: "claude-4-8", approvalMode: "always-ask" },
    })
  ).json();
  const sessionId = sess.session.sessionId;

  // --- chat ---
  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.getByPlaceholder(/输入消息/);
  await ta.waitFor();

  // Approval-mode is a custom dropdown (button), NOT a native <select>.
  await expect(page.locator("select")).toHaveCount(0);

  await ta.fill("Help me set up @theme");
  await page.getByRole("button", { name: "发送" }).click();

  // The tool name is shown on the collapsed tool row + in the pending-approval block, as the
  // short display name the Appearance switch turns on by default (`exec_command` itself stays
  // in the tooltip of both, which is not text).
  await expect(page.getByText("执行命令").first()).toBeVisible();
  // Thinking + tool calls are wrapped in a work group; header shows running/done status.
  await expect(page.getByText("运行中").first()).toBeVisible();

  // Live header statistics: the elapsed chip ticks once per second while the task runs (the
  // pending approval below keeps it running), so its text must advance with no further server
  // event. Scoped to the toolbar's details trigger (the chips now double as the "Session 信息"
  // button at the far right): the per-reply footer reuses the same 用时 ("elapsed") label once
  // the turn's stats line lands.
  const headerElapsed = page.locator(
    'button[data-tooltip="Session 信息"] span[data-tooltip="用时"]',
  );
  const elapsedBefore = await headerElapsed.textContent();
  await expect(headerElapsed).not.toHaveText(elapsedBefore);

  // Issue #150: the running status and Token total must stay disjoint in a narrow toolbar.
  await page.setViewportSize({ width: 877, height: 438 });
  const toolbar = page.locator("[data-session-toolbar]");
  const status = toolbar
    .locator('[data-state="running"]')
    .filter({ has: page.getByRole("status", { name: "运行中", exact: true }) });
  const tokenTotal = toolbar.locator('[data-tooltip="Token 累计（Token）"]');
  await expect(status).toBeVisible();
  await expect(tokenTotal).toBeVisible();
  const [runningBox, tokenBox] = await Promise.all([
    status.boundingBox(),
    tokenTotal.boundingBox(),
  ]);
  expect(runningBox.x + runningBox.width).toBeLessThanOrEqual(tokenBox.x);
  await page.setViewportSize({ width: 1280, height: 720 });

  // An approval forces its group open. A collapse request takes effect once that
  // approval is resolved, while the reader's choice to inspect the tool is retained.
  const toolGroup = page.getByRole("button", { name: /1 步/ });
  await toolGroup.click();
  await expect(toolGroup).toHaveAttribute("aria-expanded", "true");

  const toolCard = page.locator("button[aria-expanded]").filter({ hasText: "执行命令" }).first();
  await toolCard.click();
  await expect(toolCard).toHaveAttribute("aria-expanded", "true");

  // Desktop keeps the one-line pending preview (truncate); only phones wrap the command in
  // full while pending (asserted at 390 in layout.spec).
  expect(
    await page
      .getByText("$ ls -la")
      .first()
      .evaluate((el) => getComputedStyle(el).whiteSpace),
    "pending preview stays one line at desktop",
  ).toBe("nowrap");

  await page.getByRole("button", { name: "允许" }).click();

  // Final assistant answer (turn 2 from mock).
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();

  await expect(toolGroup).toHaveAttribute("aria-expanded", "false");
  await toolGroup.click();
  await expect(toolCard).toHaveAttribute("aria-expanded", "true");

  // The decision is carried ONLY by the tool card's left status icon (title/aria-label) — no
  // visible decision text at any breakpoint (the right-side pill was removed per review).
  await expect(page.locator('[aria-label="已批准 · 手动"]')).toBeVisible();
  await expect(page.getByText(/已批准/).filter({ visible: true })).toHaveCount(0);

  // External chat links open in a new tab and never navigate the SPA away — including bare URLs
  // the chat Markdown autolinks (the mock reply carries one inside a CJK sentence). A reply's link
  // to a Workspace file opens the Files panel instead (md.test.ts, reply-link.test.ts).
  const replyLink = page.locator(".md-body a", { hasText: "example.com" }).first();
  await expect(replyLink).toBeVisible();
  await expect(replyLink).toHaveAttribute("href", /^https:\/\/example\.com\//);
  await expect(replyLink).toHaveAttribute("target", "_blank");
  await expect(replyLink).toHaveAttribute("rel", "noreferrer");
  // Wide Markdown tables scroll inside the message body instead of pushing the page wide.
  const replyTable = page.locator(".md-body .md-table").filter({ has: page.getByRole("table") });
  await expect(replyTable).toBeVisible();
  await expect(replyTable).toHaveCSS("overflow-x", "auto");

  // Regression: after entering a session and rendering messages, the page must not overflow
  // horizontally (previously, with the Files dock panel closed, the sr-only upload input was
  // anchored to the initial containing block, bypassing the panel's overflow-hidden and
  // stretching the document wide enough to create a horizontal scrollbar). The turn-2 reply
  // above deliberately contains a ~170-char bare URL in CJK prose and a table with a 118-char
  // unbreakable token — this assertion also proves the URL wraps and the table scrolls inside
  // the message column instead of blowing out the page.
  const docWidth = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(docWidth.scrollWidth, "no horizontal page overflow").toBeLessThanOrEqual(
    docWidth.clientWidth,
  );

  // The stats line IS the AI reply's footer (bottom-left, mirroring the user footer's bottom-right):
  // stats + reply-time + copy, the whole line hover-gated. Scope assertions to it (NOT page-wide):
  // the top bar also renders a session cost, so a page-wide /$0.\d+/ would match the header and
  // prove nothing about this line.
  const copyBtn = page.getByRole("button", { name: "复制回复" }).first();
  const statsLine = copyBtn.locator("xpath=..");
  // Cost chip (pricing set). visible-filtered so a hidden copy elsewhere in the line (another
  // chip's phone-only twin) can never satisfy the assertion.
  await expect(statsLine.locator("text=/\\$0\\.\\d+/").filter({ visible: true })).toBeVisible();

  // Hidden by default but SPACE-RESERVED (opacity-0, not hidden). Park the cursor first: after
  // clicking 允许 ("Allow") the pointer sits where that button was and the re-render can drop a
  // hoverable row right under it, which would flake the "hidden" assert.
  await page.mouse.move(0, 0);
  await expect(statsLine).toHaveCSS("opacity", "0");
  expect(
    await copyBtn.boundingBox(),
    "footer must occupy space even while invisible",
  ).not.toBeNull();

  // Hovering the REPLY ITSELF must reveal it — the reply and its stats line share a `group` wrapper
  // for exactly this. Requiring a hover on the number row would make the footer undiscoverable.
  await page.getByText("Command finished; the result looks as expected.").first().hover();
  await expect(statsLine).toHaveCSS("opacity", "1");
  await expect(statsLine.locator("text=/\\d{1,2}:\\d{2}/")).toBeVisible();
  await copyBtn.click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toContain("Command finished");

  // The AI reply's time + copy live on the stats line (it sits right under the reply and IS its
  // footer) — the assistant message must NOT render a second footer, or one spot grows two copy
  // buttons. So the only per-message footer is the user's.
  await expect(page.getByRole("button", { name: "复制消息" })).toHaveCount(1);
  await expect(page.getByRole("button", { name: "复制回复" })).toHaveCount(1);

  // User-message footer: hidden by default but SPACE-RESERVED (opacity-0, not hidden) — with
  // `hidden` the footer would appear on hover and shove everything below it down, making the list
  // jitter as the mouse crosses it.
  const msgCopy = page.getByRole("button", { name: "复制消息" });
  const meta = msgCopy.locator("xpath=..");
  await expect(meta).toHaveCSS("opacity", "0");
  expect(
    await msgCopy.boundingBox(),
    "footer must occupy space even while invisible",
  ).not.toBeNull();

  // Hover the user bubble → its footer fades in (human-readable time + copy).
  await page.getByText("Help me set up @theme").first().hover();
  await expect(meta).toHaveCSS("opacity", "1");
  await expect(meta.locator("text=/\\d{1,2}:\\d{2}/")).toBeVisible();
  await msgCopy.click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe("Help me set up @theme");

  // The bottom dock opens this conversation's newest Trace. Keep the right dock
  // closed for the Files scenario that follows.
  await page.getByTestId("dock-toggle-bottom").click();
  const bottomDock = page.locator("[data-testid='dock'][data-position='bottom']");
  await bottomDock.getByTestId("dock-pick-trace").click();
  await expect(bottomDock.getByRole("tab", { name: "轨迹观测", selected: true })).toBeVisible();
  // The sticky toolbar names the Session's own Trace file: its number, date and size.
  await expect(bottomDock.locator("[data-slot='toolbar']").getByText(/#\d{3} · /)).toBeVisible();
  // The legend names the tool execution and model reply separately.
  await expect(bottomDock.getByText("工具调用执行").first()).toBeVisible();
  await expect(bottomDock.getByText("模型回复").first()).toBeVisible();
  // Per-task label.
  await expect(bottomDock.getByText("第 1 轮").first()).toBeVisible();
  // Global summary is grouped (counts / tokens / time-cost-TPS). The old "Request 耗时" item is
  // gone — its label said "duration" while it actually rendered a count.
  await expect(bottomDock.getByText("全局统计")).toBeVisible();
  await expect(bottomDock.getByText("Request 耗时")).toHaveCount(0);
  for (const label of ["轮次", "工具调用", "每轮平均工具调用", "输入 tokens", "输出 TPS"]) {
    await expect(bottomDock.getByText(label, { exact: true }).first()).toBeVisible();
  }
  // Time-axis zoom: Premiere-style scrubber (role=scrollbar) + −/＋ buttons.
  await expect(bottomDock.getByText("缩放", { exact: true })).toBeVisible();
  await expect(bottomDock.getByRole("scrollbar").first()).toBeVisible();
  await expect(bottomDock.getByText("1.00×")).toBeVisible();
  const timeline = bottomDock.locator(".no-scrollbar.overflow-x-auto").first();
  // Wait for the wheel event and the next paint before checking the zoom (#58).
  await timeline.hover();
  await timeline.evaluate((el) => {
    el.wheeled = new Promise((resolve) => {
      el.addEventListener(
        "wheel",
        () => requestAnimationFrame(() => requestAnimationFrame(resolve)),
        { once: true },
      );
    });
  });
  await page.mouse.wheel(0, -240);
  await timeline.evaluate((el) => el.wheeled);
  await expect(bottomDock.getByText("1.00×")).toBeVisible();
  // Zoom is still reachable through the ＋ button (1 × 1.4 = 1.40×).
  await bottomDock.getByRole("button", { name: "放大" }).click();
  await expect(bottomDock.getByText("1.00×")).toHaveCount(0);
  await expect(bottomDock.getByText("1.40×")).toBeVisible();
  // Timeline scroll container disables the vertical scrollbar (only horizontal on zoom).
  const overflowY = await timeline.evaluate((el) => getComputedStyle(el).overflowY);
  expect(overflowY).toBe("hidden");
  // Hover a timeline tool-exec segment → the matching event row highlights (cross-link).
  const seg = bottomDock.getByRole("img", { name: /exec_command · 工具调用执行/ });
  await expect(seg).toBeVisible();
  await seg.hover();
  await expect(bottomDock.locator("button.bg-amber-50").first()).toBeVisible();
  // Put the dock away: the files block below opens the right dock from a closed state.
  await page.getByTestId("dock-toggle-bottom").click();

  // --- files: HTML preview (isolated separate-origin iframe, scripts + storage) + path hidden ---
  // run.sh binds 127.0.0.1 and the spec browses on localhost, so previewIsolated=true and the
  // in-app rendered view loads via /files/preview-redirect on the separate preview origin
  // (127.0.0.1) — a real origin where localStorage works natively. The #shim-ok marker (id kept
  // from the old srcDoc-plus-shim path, which now only engages when no preview origin exists)
  // proves the page's script ran and storage was writable.
  const html = Buffer.from(
    "<html><body><h1>Hello E2E</h1><script>localStorage.setItem('e2e','1');" +
      "document.body.insertAdjacentHTML('beforeend','<p id=\\'shim-ok\\'>'+localStorage.getItem('e2e')+'</p>')" +
      "</script></body></html>",
  ).toString("base64");
  const up = await page.request.put(
    `${BASE}/api/sessions/${sessionId}/files/content?path=demo.html`,
    { data: { dataBase64: html } },
  );
  expect(up.ok(), "upload html").toBeTruthy();

  await page.goto(`${BASE}/chat/${sessionId}`);
  await page.getByTestId("dock-toggle-right").click();
  await page.getByTestId("dock-pick-workspace").click();
  const fileNode = page.locator('[data-tree-path="demo.html"]');
  await expect(fileNode).toBeVisible();
  await fileNode.click();
  // Rendered iframe present; the localStorage script ran on the preview origin → #shim-ok appended.
  const preview = page.locator('iframe[title="demo.html"]');
  await expect(preview).toBeVisible();
  await expect(preview.contentFrame().locator("#shim-ok")).toHaveText("1");
  // The tree stays beside the open preview, and the toolbar (breadcrumbs, Refresh, Upload)
  // sits above both — nothing to go back to.
  await expect(fileNode).toBeVisible();
  // The absolute Workspace path is not on this panel; it belongs to the Session details card.
  const workspaceAbs = sess.session.workspace;
  await expect(page.getByText(workspaceAbs, { exact: false })).toHaveCount(0);

  // --- message files card: only files that really exist in the workspace make the card ---
  // The mock reply mentions two backtick paths: demo.html was truly uploaded above via
  // files/content; missing-report.pdf exists nowhere. The card must render after the
  // files/stat round-trip with a single row for the existing file only.
  await ta.fill("files card test");
  await page.getByRole("button", { name: "发送" }).click();
  await expect(page.getByText(/Report generated/)).toBeVisible();
  await expect(page.getByText("1 个文件")).toBeVisible();
  // Card rows carry the 点击预览 ("click to preview") affordance — that distinguishes them from
  // the Files panel tree rows, which also use data-tooltip=<name> on their buttons.
  const cardRow = page.locator('button[data-tooltip="demo.html"]').filter({ hasText: "点击预览" });
  await expect(cardRow).toBeVisible();
  await expect(page.locator('button[data-tooltip="missing-report.pdf"]')).toHaveCount(0);
  // Clicking the row opens the Files panel preview via the normalized relative path.
  await cardRow.click();
  await expect(preview).toBeVisible();
  await expect(preview.contentFrame().locator("#shim-ok")).toHaveText("1");

  // --- sidebar collapse / expand ---
  await page.getByRole("button", { name: "收起侧栏" }).click();
  await expect(page.getByRole("button", { name: "展开侧栏" })).toBeVisible();
  await page.getByRole("button", { name: "展开侧栏" }).click();
  await expect(page.getByRole("button", { name: "收起侧栏" })).toBeVisible();

  const sidebar = page.getByRole("complementary");

  // --- group collapse / expand (the header button shows the group name, so its state
  //     lives on aria-label rather than a duplicate title tooltip) ---
  await expect(sidebar.getByText("Configure Tailwind theme")).toBeVisible();
  await sidebar.locator('button[aria-label="折叠"]').first().click();
  await expect(sidebar.getByText("Configure Tailwind theme")).toHaveCount(0);
  // The collapse state persists across a reload (localStorage, keyed per Project): the group
  // comes back rendered collapsed (an "展开" header), with its rows still hidden.
  await page.reload();
  await expect(sidebar.locator('button[aria-label="展开"]').first()).toBeVisible();
  await expect(sidebar.getByText("Configure Tailwind theme")).toHaveCount(0);
  await sidebar.locator('button[aria-label="展开"]').first().click();
  await expect(sidebar.getByText("Configure Tailwind theme")).toBeVisible();

  // --- settings: adjustable accent color + font size (default gray/white) ---
  // The username button shares its name with the Project switcher (the initial Project's
  // display name defaults to the username), so take the last match — the bottom user menu.
  await page.getByRole("button", { name: "e2euser" }).last().click();
  await page.getByRole("menuitem", { name: "设置", exact: true }).click();
  const settings = page.getByRole("dialog");
  await settings.getByRole("button", { name: "外观", exact: true }).click();
  await settings.getByRole("button", { name: "蓝", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.accent))
    .toBe("blue");
  // 大 is the old default (18px); the new default, 中, is 16px.
  await settings.getByRole("button", { name: "大", exact: true }).click();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.style.fontSize))
    .toBe("18px");
  await page.keyboard.press("Escape");

  // --- session rename (manual title wins over the auto-generated one) ---
  // Row actions live in the per-row ellipsis menu ("更多操作"); its panel is body-portaled,
  // so the items are page-level, not inside the row locator.
  const renameTarget = sidebar.locator("li", { hasText: "Configure Tailwind theme" }).first();
  await renameTarget.hover();
  await renameTarget.getByRole("button", { name: "更多操作" }).click();
  await page.getByRole("button", { name: "重命名对话" }).click();
  await page.getByLabel("标题").fill("My renamed title");
  await page.getByRole("button", { name: "保存" }).click();
  await expect(sidebar.getByText("My renamed title")).toBeVisible();
  await page.reload();
  await expect(sidebar.getByText("My renamed title")).toBeVisible();

  // --- session archive + delete (throwaway session) ---
  const throwawayRes = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/${agentId}/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8" } },
  );
  const throwawayId = (await throwawayRes.json()).session.sessionId;
  await page.reload();
  const throwaway = sidebar.locator("li", { hasText: "新对话" }).first();
  await expect(throwaway).toBeVisible();
  // Archive via the row menu: the row leaves the sidebar (the archive page lists it).
  await throwaway.hover();
  await throwaway.getByRole("button", { name: "更多操作" }).click();
  // The menu's item carries its word; the row's own hover button only an aria-label.
  await page.getByRole("button", { name: "归档", exact: true }).filter({ hasText: "归档" }).click();
  await expect(sidebar.getByText("新对话")).toHaveCount(0);
  // Its URL shows the archived stub, which deletes it after asking.
  await page.goto(`${BASE}/chat/${throwawayId}`);
  await expect(
    page.getByText("这个对话已归档。取消归档后可以查看内容，它会回到左侧列表。"),
  ).toBeVisible();
  await page.getByRole("button", { name: "删除对话" }).click();
  await page.getByRole("button", { name: "删除", exact: true }).click();
  await expect(page).not.toHaveURL(new RegExp(throwawayId));
  expect((await page.request.get(`${BASE}/api/sessions/${throwawayId}`)).status()).toBe(404);

  // Revoke this session outside the running page. A foreground check or an earlier
  // background request can discover the 401, so avoid clicking a link that may be gone.
  await expect(await page.request.post("/api/auth/logout")).toBeOK();
  expect((await page.request.get("/api/me")).status()).toBe(401);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator("form").getByRole("button", { name: "登录" })).toBeVisible();
});
