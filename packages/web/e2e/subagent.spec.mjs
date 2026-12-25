/**
 * Subagents panel as a dock tab: a spawned child session leaves only a full-width shortcut
 * row in the main stream; clicking it brings the agents tab up with that Task's call graph
 * (root + children, clickable nodes, per-node elapsed time) above the selected child's live
 * conversation. Verifies the row/panel flow live, across a mid-run reload and an
 * after-completion reload (the parent Trace stores only a session_meta pointer for the child;
 * the server expands the child Trace and the frontend reattaches it), the agents and
 * Workspace tabs COEXISTING in one dock (activating one covers, never closes, the other),
 * the historical topology (the old turn's row pins its Task back; closing the tab and
 * reopening from the toolbar returns to the latest), the child-session title generated from
 * the child's own conversation, the child staying out of the sidebar (the Agent panel is its
 * one door), the identity strip's jump-to-session button, and — in a second always-ask
 * session — that a child approval opens the compact parent group to show the badge.
 * Once the child is approved from the panel, the parent group folds again.
 * A dedicated reload-free test drives the auto-open lifecycle (auto-open on the current
 * task's first live spawn, re-armed per task, a mid-task manual close respected, an open
 * tab surviving a plain follow-up task), and a draft-flow test covers /chat/new: the panel
 * auto-opens on the session's first live spawn, and the child conversation shows its own
 * user prompt both live (forwarded by run_subagent) and after a reload (child-Trace
 * expansion).
 *
 * Standalone spec: shares one server with chat.spec.mjs, so it registers its own users here
 * (registration auto-provisions a `project-<8hex>`), independent of chat.spec's execution order.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { answer } from "./approvals.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";
/** One subagent's own line in the tree; its item holds those under it too. */
const ROW = '[data-slot="subagent-tree-row"]';

/** Register a user, wire the mock model into their auto-provisioned Project, and create one session. */
async function provisionSession(page, username, sessionOverrides = {}) {
  await provisionAndLogin(page.request, username, P);
  const projects = await (await page.request.get(`${BASE}/api/projects`)).json();
  expect(projects.projects, "auto-provisioned project").toHaveLength(1);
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

  const agentId = "default_agent";
  const sessRes = await page.request.post(
    `${BASE}/api/projects/${projectId}/agents/${agentId}/sessions`,
    { data: { provider: "custom", modelId: "claude-4-8", ...sessionOverrides } },
  );
  expect(sessRes.ok(), `create session: ${await sessRes.text()}`).toBeTruthy();
  const sess = await sessRes.json();
  return { projectId, agentId, sessionId: sess.session.sessionId };
}

/** The subagent shortcut row in the message stream (accessible name leads with 子会话 + the resolved agent name — unchanged by the bar restyle). */
const chipOf = (page) => page.getByRole("button", { name: /子会话/ }).first();

/** The child session's own user prompt (run_subagent's `prompt`): must show in the panel's child conversation, live and after reloads. */
const CHILD_PROMPT = "Count the TODO items in the repository";

/** The dock may show the child's own work group beside the parent's. */
const parentGroup = (page) => page.locator('[data-step-view]:not([data-testid="dock"] *)').first();

async function openParentGroup(page) {
  const closed = parentGroup(page).locator('[data-group-header][aria-expanded="false"]');
  if (await closed.isVisible()) await closed.click();
}

/**
 * Wait for the chip, expanding its "Reasoning & Tools" group when needed. Compact groups
 * can already be closed during the turn. Poll the whole reveal across reloads.
 */
async function revealChip(page) {
  const chip = chipOf(page);
  await expect(async () => {
    if (await chip.isVisible()) return;
    await openParentGroup(page);
    expect(await chip.isVisible()).toBeTruthy();
  }).toPass({ timeout: 15_000 });
}

/** The agents dock tab, shown (its dock visible, the tab active). */
const agentsTabActive = (page) =>
  page.getByRole("tab", { name: "Agent 面板", exact: true, selected: true });

/**
 * Click the chip and wait for the agents tab to come up shown. The reveal + click runs as
 * one polled block: the turn can finish between the two steps and collapse the group over
 * the chip, so a failed click retries from the reveal.
 */
async function openPanelViaChip(page) {
  const chip = chipOf(page);
  await expect(async () => {
    if (!(await chip.isVisible())) await openParentGroup(page);
    await chip.click({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  await expect(page.getByRole("tab", { name: "Agent 面板", exact: true })).toHaveCount(1);
  await expect(agentsTabActive(page)).toBeVisible();
}

test("subagent renders as a chip; the panel shows the call graph and child conversation, and survives reloads", async ({
  page,
}) => {
  // Approval defaults to allow-all: child sessions inherit the parent's approval mode, no
  // manual approval needed in this test.
  const { sessionId } = await provisionSession(page, "subuser");

  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.locator('[data-slot="composer"]:not([data-testid="dock"] *) textarea').first();
  await ta.waitFor();
  await ta.fill("run a subagent");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();

  // The child session leaves only a shortcut row in the stream (the nested conversation no
  // longer renders inline); it appears as soon as the child's first message binds.
  await revealChip(page);

  // --- Mid-run reload: the chip must come back from the rebuilt history and reopen a working panel. ---
  await page.reload();
  await revealChip(page);
  await openPanelViaChip(page);
  // The child conversation streams inside the panel (this text renders nowhere else while the
  // run_subagent tool card stays collapsed).
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();

  // Parent's final answer: the whole turn has ended; assertions below are deterministic.
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();

  // --- Call graph: root + child (both run on default_agent, display name "General Agent"). ---
  const graph = page.getByRole("tree", { name: "调用关系" });
  await expect(graph.getByRole("treeitem", { name: /General Agent/ })).toHaveCount(2);

  // Clicking the root switches the lower half to the main-session note; clicking the child
  // brings its conversation back.
  await graph.locator(ROW).first().click();
  await expect(page.getByText("主对话请在对话区查看")).toBeVisible();
  await graph.locator(ROW).nth(1).click();
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();

  // --- After-completion reload: chip reopens the panel, graph and conversation intact
  // (the finished turn's group is collapsed now — revealChip expands it first). ---
  await page.reload();
  await revealChip(page);
  await openPanelViaChip(page);
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
  // The child conversation keeps its USER side across a reload (child-Trace expansion carries
  // the child's own user messages; live streaming forwards the same message — both paths must
  // render the user bubble).
  await expect(page.getByTestId("dock").getByText(CHILD_PROMPT)).toBeVisible();
  await expect(
    page.getByRole("tree", { name: "调用关系" }).getByRole("treeitem", { name: /General Agent/ }),
  ).toHaveCount(2);
  // The child node shows its settled elapsed time (wall clock of the whole spawn, derived from
  // message timestamps — which is why it survives this history reload); the root shows none, so
  // exactly one duration renders in the graph.
  await expect(
    graph.getByText(/^(\d+(\.\d+)?(ms|s)|\d+m\d+s)$/),
    "one done-node duration in the graph",
  ).toHaveCount(1);

  // --- Tabs coexist: the agents tab and the Workspace tab share the right dock — opening
  // one COVERS the other (it stays in the strip, inactive) instead of closing it, which is
  // exactly what the old drawer exclusivity forbade. The workspace joins through the
  // dock's own "+" menu.
  const rightDock = page.locator('[data-testid="dock"][data-position="right"]');
  await expect(agentsTabActive(page)).toBeVisible(); // shown from the chip click above
  await rightDock.getByTestId("dock-add").click();
  await page.getByTestId("dock-add-workspace").click(); // workspace up -> agents covered, not closed
  await expect(
    rightDock.getByRole("tab", { name: "文件浏览", exact: true, selected: true }),
  ).toBeVisible();
  await expect(
    rightDock.getByRole("tab", { name: "Agent 面板", exact: true, selected: false }),
  ).toBeVisible();
  await rightDock.getByRole("tab", { name: "Agent 面板", exact: true }).click(); // and back: agents up front, workspace stays tabbed
  await expect(
    rightDock.getByRole("tab", { name: "Agent 面板", exact: true, selected: true }),
  ).toBeVisible();
  await expect(
    rightDock.getByRole("tab", { name: "文件浏览", exact: true, selected: false }),
  ).toBeVisible();
  // The covered tab's body renders nothing on screen (display:none, not a stray strip).
  await expect(page.getByText("根目录")).toBeHidden();
  // Put the workspace tab away for the blocks below via its always-visible ×; the dock
  // stays on the agents tab.
  await rightDock.locator('[data-slot="dock-tab-close"][aria-label="关闭面板: 文件浏览"]').click();
  await expect(rightDock.getByRole("tab", { name: "文件浏览", exact: true })).toHaveCount(0);
  await expect(agentsTabActive(page)).toBeVisible();

  // --- Historical topology: a plain follow-up Task makes the first turn's graph historical
  // (the boundary itself — the panel closing on a new Task — is covered by the reload-free
  // lifecycle test below; a send on a reloaded page can trip a pre-existing stream flake, so
  // this block only asserts the topology behaviors). The old turn's subagent row pins that
  // Task's graph back (a chip click is a manual open); a toolbar reopen returns to the DEFAULT
  // latest scope (task 2 spawned nothing). ---
  // Pin the page to the parent session first: if a session-list hiccup ever detours the route
  // (auto-select), this fails with an explicit URL mismatch instead of a swallowed send.
  await expect(page).toHaveURL(new RegExp(sessionId));
  await ta.fill("hello again");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();
  await expect(page.getByText("Command finished; the result looks as expected.")).toHaveCount(2);
  await openPanelViaChip(page); // the first turn's row (revealed from its collapsed group)
  await expect(graph.getByRole("treeitem", { name: /General Agent/ })).toHaveCount(2);
  // Node highlight follows the chip's child in the historical graph.
  await expect(graph.getByRole("treeitem", { name: /General Agent/ }).nth(1)).toHaveAttribute(
    "aria-selected",
    "true",
  );
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
  // Close the tab (its × — the last tab, so the dock stays on its start page and the pinned
  // scope goes with the tab), then reopen from the start page -> back to the DEFAULT
  // latest-Task scope.
  await rightDock
    .locator('[data-slot="dock-tab-close"][aria-label="关闭面板: Agent 面板"]')
    .click();
  await expect(rightDock.getByTestId("dock-picker")).toBeVisible();
  await rightDock.getByTestId("dock-pick-agents").click();
  await expect(agentsTabActive(page)).toBeVisible();
  // A plain turn has no child of its own. Reopening still shows the latest delegation.
  await expect(graph.getByRole("treeitem", { name: /General Agent/ })).toHaveCount(2);

  // --- Child session title: generated by the model from the run_subagent prompt that spawned it (async, poll until persisted). ---
  const childOf = async () => {
    const list = await (
      await page.request.get(`${BASE}/api/sessions/${sessionId}/subagents`)
    ).json();
    return list.items[0] ?? null;
  };
  await expect
    .poll(async () => (await childOf())?.title ?? null, { timeout: 10000 })
    .toBe("Subagent TODO summary");
  const child = await childOf();
  // --- The child's OWN Trace session_meta records source=subagent: written by core's spawn
  // site, the single source of truth (the server's registration fallback cannot mask this —
  // it never writes the child Trace), and what the derived list source ultimately rests on. ---
  const childMessages = await (
    await page.request.get(`${BASE}/api/sessions/${child.sessionId}/messages`)
  ).json();
  const childMeta = childMessages.messages.find(
    (m) => m.type === "session_meta" && !m.origin?.length,
  );
  expect(childMeta, "child trace session_meta").toBeTruthy();
  expect(childMeta.payload.source).toBe("subagent");

  // --- Sidebar: the child session (source=subagent) is in no list — the Agent panel is its
  // one door. After a reload the sidebar holds the parent and no folder at all (已归档对话 is the
  // button at its foot), and the chip still opens the child in the panel. ---
  await page.reload();
  const sidebar = page.getByRole("complementary");
  await expect(sidebar.getByText("Subagent TODO summary")).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: /^后台会话|^已归档(?!对话)/ })).toHaveCount(0);
  await openPanelViaChip(page);
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
});

test("the chip, shortcuts and right dock reuse the Agent panel in its own conversation", async ({
  page,
}) => {
  const { sessionId, projectId, agentId } = await provisionSession(page, "oneagentpanel");
  const other = await page.request.post(
    BASE + "/api/projects/" + projectId + "/agents/" + agentId + "/sessions",
    {
      data: { provider: "custom", modelId: "claude-4-8" },
    },
  );
  expect(other.ok()).toBe(true);
  const otherId = (await other.json()).session.sessionId;
  const tab = page.getByRole("tab", { name: "Agent 面板", exact: true });
  async function fromMenus() {
    const toggle = page.getByTestId("dock-toggle-right");
    if ((await toggle.getAttribute("aria-pressed")) === "true") await toggle.click();
    await page.getByRole("button", { name: "快捷方式", exact: true }).click();
    await page.getByTestId("dock-launcher-open-agents").click();
    await expect(tab).toHaveCount(1);
    await page.getByTestId("dock-add").click();
    await page.getByTestId("dock-add-agents").click();
    await expect(tab).toHaveCount(1);
    await expect(tab).toHaveAttribute("aria-selected", "true");
  }
  await page.goto(BASE + "/chat/" + sessionId);
  const composer = page.locator('[data-slot="composer"]:not([data-testid="dock"] *)').first();
  await composer.locator("textarea").fill("run a subagent");
  await composer.getByRole("button", { name: "发送", exact: true }).click();
  await revealChip(page);
  await openPanelViaChip(page);
  await fromMenus();
  await page.reload();
  await revealChip(page);
  await openPanelViaChip(page);
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
  await page.goto(BASE + "/chat/" + otherId);
  await fromMenus();
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toHaveCount(0);
  await page.goto(BASE + "/chat/" + sessionId);
  await revealChip(page);
  await openPanelViaChip(page);
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
});

test("auto-open lifecycle: spawn opens the tab, a plain task keeps it, manual close is respected per task", async ({
  page,
}) => {
  // A dedicated fresh session with NO reloads: every send happens on a live, never-reloaded
  // page, so the assertions are deterministic (a send on a reloaded page can trip a
  // pre-existing stream flake unrelated to the panel — documented on PR #78).
  const { sessionId } = await provisionSession(page, "subuser4");
  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.locator('[data-slot="composer"]:not([data-testid="dock"] *) textarea').first();
  await ta.waitFor();
  // The tab's × is the pointer's; the keyboard closes the tab with Delete.
  const closeAgentsTab = () =>
    page.locator('[data-slot="dock-tab-close"][aria-label="关闭面板: Agent 面板"]').click();

  // Task 1 spawns: the tab comes up ITSELF once the spawn goes live (no clicks).
  await ta.fill("run a subagent");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();
  await expect(agentsTabActive(page)).toBeVisible();
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  await expect(agentsTabActive(page)).toBeVisible(); // stays up after the task

  // Task 2 (plain): an open tab SURVIVES the boundary — the arrangement is the user's, and
  // a task that spawns nothing neither opens nor closes anything.
  await ta.fill("hello again");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();
  await expect(page.getByText("Command finished; the result looks as expected.")).toHaveCount(2);
  await expect(agentsTabActive(page)).toBeVisible();

  // Task 3 spawns again after a manual close: the auto-open is RE-ARMED per task (the mock
  // delays this spawn ~800ms, keeping close -> auto-open observable in order); a manual
  // close mid-task is then respected until the next boundary.
  await closeAgentsTab(); // manual close between tasks (the tab's ×)
  await expect(agentsTabActive(page)).toHaveCount(0);
  await ta.fill("run another subagent");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();
  await expect(agentsTabActive(page)).toBeVisible(); // spawn -> auto-open again
  await closeAgentsTab(); // manual close mid-task: the task's one attempt is consumed
  await expect(agentsTabActive(page)).toHaveCount(0);
  await expect(page.getByText("Command finished; the result looks as expected.")).toHaveCount(3);
  await expect(agentsTabActive(page)).toHaveCount(0); // stayed closed for the task
});

test("an approval inside the subagent stays discoverable via the chip badge and actionable from the panel", async ({
  page,
}) => {
  // always-ask: the parent's run_subagent needs a manual allow, and the child's own
  // exec_command then parks on a NESTED approval (the child inherits the approval mode).
  const { sessionId } = await provisionSession(page, "subuser2", { approvalMode: "always-ask" });
  await setAccountPrefs(page.request, { activityDisplayMode: "compact" });

  await page.goto(`${BASE}/chat/${sessionId}`);
  const ta = page.locator('[data-slot="composer"]:not([data-testid="dock"] *) textarea').first();
  await ta.waitFor();
  await ta.fill("run a subagent");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();

  // Approve the parent's run_subagent in the main stream.
  await answer(page.getByRole("button", { name: "允许" }));

  // The child's exec_command approval surfaces on the chip (待审批 joins its accessible name)
  // and as a mark on the right-dock toggle, which its name says — discoverable with the panel closed.
  const parent = parentGroup(page);
  await expect(parent).toHaveAttribute("data-step-view", "compact");
  const pendingChip = parent.getByRole("button", { name: /子会话.*待审批/ });
  await expect(pendingChip).toBeVisible();
  const rightToggle = page.getByTestId("dock-toggle-right");
  await expect(rightToggle).toHaveAccessibleName(/子 Agent 有待审批/);
  await expect(rightToggle.locator("[data-slot=corner-mark] [data-status=pending]")).toBeVisible();

  // Open the panel from the chip and approve the child's tool call from inside it.
  await pendingChip.click();
  await expect(
    page.getByRole("tab", { name: "Agent 面板", exact: true, selected: true }),
  ).toBeVisible();
  await expect(page.locator('[data-slot="confirmation-title"]')).toHaveText("允许运行这条命令？");
  await answer(page.getByRole("button", { name: "允许" }));

  // The child completes inside the panel, and the parent's turn then runs to completion.
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  // The pending badge is gone once the approval is decided (asserted on the always-visible
  // toolbar toggle — the chip itself collapses with its group when the turn ends).
  await expect(rightToggle).not.toHaveAccessibleName(/子 Agent 有待审批/);
  await expect(rightToggle.locator("[data-slot=corner-mark] [data-status=pending]")).toHaveCount(0);
  await expect(parent.locator("[data-group-header]")).toHaveAttribute("aria-expanded", "false");
});

test("draft flow: the panel auto-opens on the first live spawn and the child conversation shows its user prompt", async ({
  page,
}) => {
  // No pre-created session: the conversation is BORN FROM THE /chat/new DRAFT — the flow where
  // the panel has never been opened for the session and must introduce itself on the first
  // live spawn (owner report: a child ran invisibly after new-chat + send).
  await provisionAndLogin(page.request, "subuser3", P);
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

  await page.goto(`${BASE}/chat/new`);
  const ta = page.locator('[data-slot="composer"]:not([data-testid="dock"] *) textarea').first();
  await ta.waitFor();
  await ta.fill("run a subagent");
  await ta
    .locator('xpath=ancestor::*[@data-slot="composer"][1]')
    .getByRole("button", { name: "发送", exact: true })
    .click();
  // The conversation's own address stands only until the panel opens and is the page in use: then
  // the address is the panel's, beside the conversation.
  await page.waitForURL(/\/chat\/session-|[?&]beside=session-/);

  // The panel auto-opens as soon as the spawn goes live — no clicks (the child's exec_command
  // sleeps ~1s, so the Task reliably outlives the draft navigation and the client attaches
  // while the spawn is still running).
  await expect(
    page.getByRole("tab", { name: "Agent 面板", exact: true, selected: true }),
  ).toBeVisible();
  // The child conversation INCLUDES its user side while LIVE: run_subagent forwards the child's
  // input message itself (origin-tagged), not just the model's output.
  await expect(page.getByTestId("dock").getByText(CHILD_PROMPT)).toBeVisible();
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();

  // After a reload the same user message comes back from the child-Trace expansion.
  await page.reload();
  await revealChip(page);
  await openPanelViaChip(page);
  await expect(page.getByTestId("dock").getByText(CHILD_PROMPT)).toBeVisible();
  await expect(page.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
});

test("previous and next turns retain the original child through another send and a cold reopen", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const { sessionId } = await provisionSession(page, "childturnreader");
  // Its last part reads the panel in English, and leaves the account so for whoever runs it again.
  await setAccountPrefs(page.request, { lang: "zh" });
  await page.goto(`${BASE}/chat/${sessionId}`);
  const parent = page.locator(`[data-workspace-page="chat:${sessionId}"]`);
  const graph = page.getByRole("tree", { name: "调用关系" });
  const dock = page.locator('[data-testid="dock"][data-position="right"]');
  const identity = dock.getByRole("button", { name: /^复制会话 ID · session-/ });
  const childId = async () => (await identity.getAttribute("aria-label")).split(" · ")[1];
  async function send(value, count) {
    // The panel's composer stands in the same page: while the turn before still ends, its button is
    // the only one of this name. The words and the press belong to the conversation's own composer.
    const composer = parent.locator('[data-slot="composer"]').first();
    await composer.locator("textarea").fill(value);
    await composer.getByRole("button", { name: "发送", exact: true }).click();
    await expect(
      parent.getByText("Command finished; the result looks as expected.", { exact: true }),
    ).toHaveCount(count);
  }
  await send("run a subagent", 1);
  await expect(graph.getByRole("treeitem")).toHaveCount(2);
  const firstId = await childId();
  expect(firstId).toMatch(/^session-/);
  await send("run another subagent", 2);
  const previous = dock.getByRole("button", { name: "上一轮", exact: true });
  const next = dock.getByRole("button", { name: "下一轮", exact: true });
  await expect(previous).toBeEnabled();
  // A narrow panel shows the pager in a bar of its own; either way one of them is on screen.
  const readout = dock
    .locator('[aria-live="polite"]')
    .filter({ hasText: /^第 \d+ 轮$/, visible: true });
  await expect(readout).toHaveText("第 2 轮");
  await expect(next).toBeDisabled();
  const title = await dock.getByText("调用关系", { exact: true }).boundingBox();
  const pageNumber = await readout.boundingBox();
  expect(pageNumber.x).toBeGreaterThan(title.x + title.width);
  expect(
    Math.abs(pageNumber.y + pageNumber.height / 2 - (title.y + title.height / 2)),
  ).toBeLessThan(3);
  const secondId = await childId();
  expect(secondId).not.toBe(firstId);
  await previous.focus();
  await page.keyboard.press("Enter");
  await expect(readout).toHaveText("第 1 轮");
  await expect(previous).toBeDisabled();
  await expect(identity).toHaveAccessibleName(`复制会话 ID · ${firstId}`);
  await graph.getByRole("treeitem").last().focus();
  await send("run another subagent", 3);
  await expect(identity).toHaveAccessibleName(`复制会话 ID · ${firstId}`);
  await expect(dock.getByText("Subagent report: 3 TODOs")).toBeVisible();
  await next.click();
  await expect(identity).toHaveAccessibleName(`复制会话 ID · ${secondId}`);
  await next.click();
  await expect(next).toBeDisabled();
  await expect(identity).not.toHaveAccessibleName(`复制会话 ID · ${firstId}`);
  await expect(identity).not.toHaveAccessibleName(`复制会话 ID · ${secondId}`);

  // Push all three delegations outside the parent's initial twenty-turn transcript.
  for (let i = 0; i < 21; i += 1) {
    const sent = await page.request.post(`${BASE}/api/sessions/${sessionId}/tasks`, {
      data: { input: [{ type: "text", text: `Plain follow-up ${i}` }] },
    });
    await expect(sent).toBeOK();
    await expect
      .poll(async () => {
        const response = await page.request.get(`${BASE}/api/sessions/${sessionId}`);
        return (await response.json()).session.status;
      })
      .toBe("idle");
  }

  const cold = await context.newPage();
  await page.close();
  await cold.goto(`${BASE}/chat/${sessionId}`);
  const previousCold = cold.getByRole("button", { name: "上一轮", exact: true });
  await cold
    .locator(`[data-workspace-page="chat:${sessionId}"]`)
    .locator('[data-slot="composer"] textarea')
    .first()
    .waitFor();
  const toggle = cold.getByTestId("dock-toggle-right");
  await expect(toggle).toHaveAttribute("aria-pressed", /true|false/);
  if ((await toggle.getAttribute("aria-pressed")) === "false") await toggle.click();
  const pick = cold.getByTestId("dock-pick-agents");
  if (await pick.isVisible()) await pick.click();
  await expect(agentsTabActive(cold)).toBeVisible();
  await previousCold.click();
  await previousCold.click();
  await expect(
    cold.getByTestId("dock").getByRole("button", { name: `复制会话 ID · ${firstId}` }),
  ).toBeVisible();
  await expect(cold.getByTestId("dock").getByText("Subagent report: 3 TODOs")).toBeVisible();
  await expect(cold.getByTestId("dock").getByText(CHILD_PROMPT)).toBeVisible();
  await cold.getByTestId("subagent-open-session").click();
  await expect(cold).toHaveURL(new RegExp(`/chat/${firstId}$`));

  await setAccountPrefs(cold.request, { lang: "en" });
  // High enough for the call graph in a panel as narrow as the drag below makes it.
  await cold.setViewportSize({ width: 1280, height: 920 });
  await cold.goto(`${BASE}/chat/${sessionId}`);
  const narrow = cold
    .getByTestId("dock")
    .filter({ has: cold.getByText("Call graph", { exact: true }) });
  const previousEn = narrow.getByRole("button", { name: "Previous turn", exact: true });
  const composer = cold.locator(`[data-workspace-page="chat:${sessionId}"] textarea`).first();
  await expect(composer).toBeVisible();
  const englishToggle = cold.getByTestId("dock-toggle-right");
  await expect(englishToggle).toHaveAttribute("aria-pressed", /true|false/);
  if ((await englishToggle.getAttribute("aria-pressed")) === "false") await englishToggle.click();
  // A Session tool opened from the start page lives in its window, so the reload can come back
  // on the start page instead: its Agents tile opens the panel again.
  const englishPick = cold.getByTestId("dock-pick-agents");
  await expect(previousEn.or(englishPick)).toBeVisible();
  if (await englishPick.isVisible()) await englishPick.click();
  await expect(previousEn).toBeVisible();
  await expect(narrow.getByText("Page 3", { exact: true }).filter({ visible: true })).toBeVisible();
  await expect(previousEn).toBeEnabled();
  await previousEn.click();
  const englishPage = narrow.getByText("Page 2", { exact: true }).filter({ visible: true });
  await expect(englishPage).toBeVisible();
  const handle = cold.locator('[data-testid="dock-resizer"][aria-orientation="vertical"]:visible');
  const grip = await handle.boundingBox();
  const dockBox = await narrow.boundingBox();
  const y = grip.y + grip.height / 2;
  await cold.mouse.move(grip.x + grip.width / 2, y);
  await cold.mouse.down();
  await cold.mouse.move(dockBox.x + dockBox.width - 360, y, { steps: 10 });
  await cold.mouse.up();
  const headingBox = await narrow.getByText("Call graph", { exact: true }).boundingBox();
  const narrowBox = await narrow.boundingBox();
  const readoutBox = await englishPage.boundingBox();
  expect(narrowBox.width).toBeLessThan(480);
  expect(readoutBox.x).toBeGreaterThan(headingBox.x + headingBox.width);
  expect(
    Math.abs(readoutBox.y + readoutBox.height / 2 - (headingBox.y + headingBox.height / 2)),
  ).toBeLessThan(3);
  // In a lower window the graph gives way to a line of its own, which has the pager too.
  await cold.setViewportSize({ width: 1280, height: 640 });
  await expect(narrow.getByText("Call graph", { exact: true })).toBeHidden();
  await expect(englishPage).toBeVisible();
});

test("a fork can read the copied messages without acquiring its source's child in the Agents panel", async ({
  page,
}) => {
  const { sessionId } = await provisionSession(page, "forkchildreader");
  const path = BASE + "/api/sessions/" + sessionId;
  await page.goto(BASE + "/chat/" + sessionId);
  await page.locator('[data-slot="composer"] textarea').first().fill("run a subagent");
  await page.getByRole("button", { name: "发送", exact: true }).click();
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  const { items } = await (await page.request.get(path + "/subagents")).json();
  expect(items).toHaveLength(1);
  const { files } = await (await page.request.get(path + "/traces")).json();
  const { index } = files.at(-1);
  const { events } = await (
    await page.request.get(path + "/traces/" + index + "?limit=100")
  ).json();
  const ordinal = events.findLastIndex(
    (record) =>
      record.type === "model_msg" &&
      !record.origin?.length &&
      record.payload?.role === "assistant" &&
      typeof record.payload.text === "string",
  );
  expect(ordinal).toBeGreaterThan(0);
  const fork = await page.request.post(path + "/fork", {
    data: { position: { fileIndex: index, ordinal } },
  });
  await expect(fork).toBeOK();
  const forkId = (await fork.json()).session.sessionId;
  const forkRoster = await page.request.get(BASE + "/api/sessions/" + forkId + "/subagents");
  expect((await forkRoster.json()).items).toEqual([]);
  await page.goto(BASE + "/chat/" + forkId);
  await expect(page.getByText("Command finished; the result looks as expected.")).toBeVisible();
  await revealChip(page);
  await openPanelViaChip(page);
  const dock = page.getByTestId("dock");
  await expect(dock.getByTestId("subagent-open-session")).toHaveCount(0);
  await expect(dock.getByText("这个对话还没有子 Agent")).toBeVisible();
});

test("the Agent panel copies the complete ID of the original child Session", async ({ page }) => {
  const { sessionId } = await provisionSession(page, "childcopy");
  await page.goto(BASE + "/chat/" + sessionId);
  const composer = page.locator('[data-slot="composer"]:not([data-testid="dock"] *)').first();
  await composer.locator("textarea").fill("run a subagent");
  await composer.getByRole("button", { name: "发送", exact: true }).click();
  await revealChip(page);
  await chipOf(page).click();
  const response = await page.request.get(BASE + "/api/sessions/" + sessionId + "/subagents");
  expect(response.ok()).toBe(true);
  const { items } = await response.json();
  expect(items).toHaveLength(1);
  const childId = items[0].sessionId;
  expect(childId).not.toBe(sessionId);
  await page
    .getByTestId("dock")
    .getByRole("button", { name: `复制会话 ID · ${childId}`, exact: true })
    .click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(childId);
});
