/**
 * A conversation's right dock gains a Session tool as another tab of the dock on screen, on
 * whichever machine the conversation runs. The machine ("Office") is answered at this server's
 * proxy (`/server/office/…`) over the page's socket, forwarded to this server's own routes.
 *
 * - A reload while a tool sits beside a conversation brings that conversation back on the tool's
 *   address, with every tab its dock had. Back on it from the sidebar, the dock shows the same tabs
 *   with the tool still in front. Opening Terminal from the dock's "+" adds it to the same dock, and
 *   choosing Memory there shows the tab it already has: the page on screen stays, the dock is not
 *   rebuilt, and Files stays one click away. A local conversation does the same.
 */
import { test, expect } from "@playwright/test";
import { ADMIN_ID, ADMIN_PASSWORD, login } from "./auth.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";
import { watchSocket } from "./api-socket.mjs";
import { moveDock } from "./move-dock.mjs";

const machineId = "office";
const remote = "/server/" + machineId;
const model = { provider: "custom", modelId: "claude-4-8" };
const ok = (body) => ({ status: 200, body });

const office = {
  machineId,
  id: "ssh:Office",
  alias: "Office",
  local: false,
  member: true,
  installed: { version: "1", at: "2026-12-01T00:00:00Z" },
  connection: { pid: 1 },
  socket: null,
  api: null,
  status: null,
  root: "/tmp",
};

/** The conversation on screen: the one workspace page shown, alone or beside its dock's tool. */
const conversation = (page) => page.locator("[data-workspace-page][data-pane]");
const dockAt = (page, position) =>
  page
    .locator(`[data-testid="dock"][data-position="${position}"][data-open="true"]`)
    .filter({ visible: true });
const tab = (dock, key) => dock.locator(`[data-testid="dock-tab"][data-tab-id^="${key}"]`);
const toolTab = (dock, kind) => tab(dock, `:app:session-tool/${kind}/`);

/**
 * Lists `remoteIds` as the machine's conversations and every other one as this server's, the
 * way the hub's sidebar sees them; the machine's own calls reach this server's routes.
 */
async function machineWithSessions(page, project, remoteIds) {
  const socket = await watchSocket(page, {
    forwardPath: (path) => (path.startsWith(remote + "/api/") ? path.slice(remote.length) : path),
  });
  socket.answer("GET", project + "/machines", () =>
    ok({ machines: [office], imageVersion: "1", job: null, jobs: [] }),
  );
  const listed = (keep) => async (call) => {
    const res = await page.request.post(project + "/sessions/batch", { data: call.body });
    const body = await res.json();
    for (const result of body.results ?? [])
      if (result.ok) result.sessions = result.sessions.filter((s) => keep(s.sessionId));
    return { status: res.status(), body };
  };
  socket.answer(
    "POST",
    project + "/sessions/batch",
    listed((id) => !remoteIds.includes(id)),
  );
  socket.answer(
    "POST",
    remote + project + "/sessions/batch",
    listed((id) => remoteIds.includes(id)),
  );
}

async function createSession(page, project, title) {
  const created = await page.request.post(project + "/agents/default_agent/sessions", {
    data: model,
  });
  expect(created.ok(), await created.text()).toBeTruthy();
  const { session } = await created.json();
  await expect(
    await page.request.patch("/api/sessions/" + session.sessionId, { data: { title } }),
  ).toBeOK();
  return session.sessionId;
}

async function openFromSidebar(page, sid) {
  await page.locator(`button[data-session-id="${sid}"]:visible`).click();
  await expect(page.locator(`[data-workspace-page="chat:${sid}"][data-pane]`)).toBeVisible();
}

async function addFromDock(page, kind) {
  await dockAt(page, "right").getByTestId("dock-add").click();
  await page.getByTestId("dock-add-" + kind).click();
}

/** The terminals a local run started end with the test, so the next one starts from none. */
async function closeTerminals(request) {
  const { terminals } = await (await request.get("/api/terminals")).json();
  for (const terminal of terminals) await request.delete("/api/terminals/" + terminal.id);
}

for (const where of ["remote", "local"]) {
  test(`a ${where} conversation opens tools as more tabs of its own dock after a reload left it on a tool`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1360, height: 820 });
    // The administrator, like the other specs with a machine: its sidebar lists the machine's rows.
    await login(page.request, ADMIN_ID, ADMIN_PASSWORD);
    await setAccountPrefs(page.request, { lang: "en", initialPasswordBannerDismissed: true });
    const { projects } = await (await page.request.get("/api/projects")).json();
    const project = "/api/projects/" + projects[0].projectId;
    await expect(
      await page.request.put(project + "/models", {
        data: {
          defaultModel: model,
          models: [
            { ...model, apiKey: "sk-mock", baseUrl: process.env.MOCK_URL, contextWindow: 200000 },
          ],
        },
      }),
    ).toBeOK();
    const other = await createSession(page, project, "Other conversation");
    const sid = await createSession(page, project, "Dock conversation");
    await machineWithSessions(page, project, where === "remote" ? [sid] : []);
    try {
      await page.goto("/chat/new");
      await openFromSidebar(page, sid);
      // The conversation's own Files tab on the right, which its stored arrangement keeps.
      await page.getByTestId("dock-toggle-bottom").filter({ visible: true }).click();
      await page.getByTestId("dock-pick-workspace").filter({ visible: true }).click();
      await moveDock(dockAt(page, "bottom"));
      await expect(tab(dockAt(page, "right"), "workspace")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      // A Session tool beside it, then a reload on that tool's address.
      await addFromDock(page, "memory");
      await expect(toolTab(dockAt(page, "right"), "memory")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await page.reload();
      await expect(toolTab(dockAt(page, "right"), "memory")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(dockAt(page, "right").getByTestId("dock-tab")).toHaveCount(2);

      // Away to another conversation and back: the conversation's own dock, both tabs as left.
      await openFromSidebar(page, other);
      await openFromSidebar(page, sid);
      const dock = dockAt(page, "right");
      await expect(toolTab(dock, "memory")).toHaveAttribute("aria-selected", "true");
      await expect(tab(dock, "workspace")).toHaveCount(1);
      // A page or dock rebuilt from scratch loses these marks; the same nodes keep them.
      await conversation(page).evaluate((node) => {
        node.dataset.e2eKept = "page";
      });
      await dock.evaluate((node) => {
        node.dataset.e2eKept = "dock";
      });

      await addFromDock(page, "terminal");
      await expect(toolTab(dockAt(page, "right"), "terminal")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(conversation(page)).toHaveAttribute("data-e2e-kept", "page");
      await expect(dockAt(page, "right")).toHaveAttribute("data-e2e-kept", "dock");
      await expect(tab(dockAt(page, "right"), "workspace")).toHaveCount(1);

      // Memory is still in that strip: choosing it again shows its tab, not a second one.
      await addFromDock(page, "memory");
      await expect(toolTab(dockAt(page, "right"), "memory")).toHaveAttribute(
        "aria-selected",
        "true",
      );
      await expect(dockAt(page, "right").getByTestId("dock-tab")).toHaveCount(3);
      await expect(conversation(page)).toHaveAttribute("data-e2e-kept", "page");
      await expect(dockAt(page, "right")).toHaveAttribute("data-e2e-kept", "dock");

      // Files is still one click away in that strip.
      await tab(dockAt(page, "right"), "workspace").click();
      await expect(tab(dockAt(page, "right"), "workspace")).toHaveAttribute(
        "aria-selected",
        "true",
      );
    } finally {
      await closeTerminals(page.request);
    }
  });
}
