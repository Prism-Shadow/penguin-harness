/**
 * Switching Projects: what one Project shows and asks for must never carry into another.
 *
 * - Given the current Project picked again from the switcher, its Agents and the draft page stay
 *   (the switch is a no-op; clearing the list there once left the sidebar empty for good). On the
 *   plugin library page, the newly current Project's install state replaces the previous one's
 *   even though both Projects have an Agent of the same id.
 * - Given Project A's Agent list answers late, after the user has switched to Project B, the
 *   Agents page shows only B's Agents — before and after A's answer lands — and no request
 *   names an Agent of A under B.
 * - Given a slow machine (renderer CPU throttled, every API answer delayed at random from a fixed
 *   seed) and a conversation of an A-only Agent open, when the user switches A→B→A→B with clicks
 *   landing mid-load, several times over, each Project settles on its own conversation and
 *   Agents, no request pairs a Project with an Agent of the other, and no `agent_not_found`
 *   (「该 Agent 已不存在。」) comes back. A new chat in B whose remembered draft names A's Agent
 *   (written while A's Agents were on screen) asks nothing about it either, and neither does the
 *   cost center opened on A's Agent (`/usage?agentId=`) once the user switches to B.
 *
 * A Project is created with a display name different from the username: a newly registered
 * user's initial Project is named after the user, and the account button at the sidebar's foot
 * shows the username too, so locating by name would match both.
 */
import { test, expect } from "@playwright/test";
import { provisionAndLogin } from "./auth.mjs";
import { watchSocket } from "./api-socket.mjs";
import { setAccountPrefs } from "./account-prefs.mjs";

const BASE = process.env.BASE_URL;
const MOCK = process.env.MOCK_URL;
const P = "password123";

/** The mock model on a Project: one without credentials raises an onboarding overlay over every click. */
async function configureModels(request, projectId, modelIds = ["claude-4-8"]) {
  const put = await request.put(`${BASE}/api/projects/${projectId}/models`, {
    data: {
      defaultModel: { provider: "custom", modelId: "claude-4-8" },
      models: modelIds.map((modelId) => ({
        provider: "custom",
        modelId,
        apiKey: "sk-mock",
        baseUrl: MOCK,
        contextWindow: 200000,
      })),
    },
  });
  expect(put.ok(), `put models ${projectId}`).toBeTruthy();
}

/**
 * A user name for this test run: `--repeat-each` reruns a test against the same data root, where
 * the first run's Projects already exist, so each repetition provisions its own user.
 */
function userFor(base) {
  const index = test.info().repeatEachIndex;
  return index === 0 ? base : `${base}${index}`;
}

async function ok(res, what) {
  expect(res.ok(), `${what}: ${res.status()} ${await res.text()}`).toBeTruthy();
  return res.json();
}

/**
 * Two Projects of one user, each with an Agent the other does not have and a conversation on
 * it: A = the user's initial Project renamed "Alpha Project" with `alpha_only`, B = a new
 * "Beta Project" with `beta_only`. Returns each Project's full Agent set as the server lists it,
 * which is what the request watch below checks every request against.
 */
async function twoProjects(request, user) {
  await provisionAndLogin(request, user, P);
  const a = (await ok(await request.get(`${BASE}/api/projects`), "list projects")).projects[0]
    .projectId;
  await ok(
    await request.patch(`${BASE}/api/projects/${a}`, { data: { name: "Alpha Project" } }),
    "rename A",
  );
  // A non-admin's Project id must be prefixed with <username>-.
  const b = (
    await ok(
      await request.post(`${BASE}/api/projects`, {
        data: { projectId: `${user}-beta`, name: "Beta Project" },
      }),
      "create B",
    )
  ).project.projectId;
  const sessions = {};
  for (const [projectId, agentId, name] of [
    [a, "alpha_only", "Alpha Agent"],
    [b, "beta_only", "Beta Agent"],
  ]) {
    await configureModels(request, projectId);
    await ok(
      await request.post(`${BASE}/api/projects/${projectId}/agents`, { data: { agentId, name } }),
      `create ${agentId}`,
    );
    const created = await ok(
      await request.post(`${BASE}/api/projects/${projectId}/agents/${agentId}/sessions`, {
        data: { provider: "custom", modelId: "claude-4-8" },
      }),
      `session on ${agentId}`,
    );
    sessions[projectId] = created.session.sessionId;
  }
  const agentsOf = new Map();
  for (const projectId of [a, b]) {
    const listed = await ok(
      await request.get(`${BASE}/api/projects/${projectId}/agents`),
      `agents of ${projectId}`,
    );
    agentsOf.set(projectId, new Set(listed.agents.map((x) => x.agentId)));
  }
  return { a, b, sessions, agentsOf };
}

/**
 * Records every request that names an Agent under a Project that has no such Agent — in the
 * path (`/api/projects/:p/agents/:a/…`), in an `agentId` query, or in a session-list batch
 * body — and every answer that says `agent_not_found`. Requests about Projects outside
 * `agentsOf` are not judged.
 *
 * Every call now rides the API socket as a frame, where `page.on("request")` cannot see it
 * (`packages/web/src/api/socket.ts`); the socket is judged too, by the same rule, so this
 * watch stays exactly as strong as it was over HTTP instead of quietly seeing nothing. The
 * few calls HTTP still carries (auth, a read retried after a socket timeout) are judged by
 * the page events as before, so neither transport escapes the watch.
 */
function watchProjectAgentPairs(page, agentsOf, frames) {
  const bad = [];
  watched = bad;
  const judgeRequest = (method, path, body) => {
    const url = new URL(path, BASE);
    const parts = url.pathname.split("/").map((p) => decodeURIComponent(p));
    // ["", "api", "projects", projectId, kind, rest…]
    if (parts[1] !== "api" || parts[2] !== "projects" || parts[3] === undefined) return;
    const known = agentsOf.get(parts[3]);
    if (known === undefined) return;
    const named = [];
    if (parts[4] === "agents" && parts[5] !== undefined && parts[5] !== "") named.push(parts[5]);
    const queried = url.searchParams.get("agentId");
    if (queried) named.push(queried);
    if (parts[4] === "sessions" && parts[5] === "batch" && method === "POST") {
      for (const r of body?.requests ?? []) named.push(r.agentId);
    }
    for (const agentId of named) {
      if (!known.has(agentId)) {
        bad.push(`${method} ${url.pathname}${url.search} names ${agentId} under ${parts[3]}`);
      }
    }
  };
  const judgeAnswer = (method, path, status, body) => {
    if (status !== 404) return;
    const text = typeof body === "string" ? body : JSON.stringify(body ?? "");
    if (text.includes("agent_not_found")) {
      bad.push(`agent_not_found from ${method} ${new URL(path, BASE).pathname}`);
    }
  };
  page.on("request", (req) => {
    const url = new URL(req.url());
    let body;
    if (req.method() === "POST") {
      try {
        body = JSON.parse(req.postData() ?? "{}");
      } catch {
        body = undefined;
      }
    }
    judgeRequest(req.method(), `${url.pathname}${url.search}`, body);
  });
  page.on("response", async (res) => {
    if (res.status() !== 404 || !res.url().includes("/api/")) return;
    const body = await res.text().catch(() => "");
    judgeAnswer(res.request().method(), new URL(res.url()).pathname, res.status(), body);
  });
  frames.onCall((call) => judgeRequest(call.method, call.path, call.body));
  frames.onAnswer((answer, call) =>
    judgeAnswer(call.method, call.path, answer.status, answer.body),
  );
  return bad;
}

/** The running test's mismatched requests, printed when the test fails before it asserts them. */
let watched = null;
test.afterEach(async ({}, testInfo) => {
  if (watched !== null && watched.length > 0 && testInfo.status !== testInfo.expectedStatus) {
    console.log(`mismatched Project/Agent requests:\n${watched.join("\n")}`);
  }
  watched = null;
});

/** Deterministic PRNG (mulberry32): the same seed gives the same delays on every run. */
function seededRandom(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6d2b79f5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Opens the switcher (its trigger reads the current Project's name) and picks `to`. The menu row
 * is the only button whose name starts with `to` while `from` is current. Retried, because a
 * render landing between the two clicks may close the menu on a throttled machine.
 */
async function switchProject(page, from, to) {
  await expect(async () => {
    const row = page.getByRole("button", { name: new RegExp(`^${to}`) });
    if (!(await row.first().isVisible())) {
      await page.getByRole("button", { name: from, exact: true }).click({ timeout: 2_000 });
    }
    await row.first().click({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
}

test("clicking the current Project in the dropdown: Agent and Session lists must not disappear", async ({
  page,
}) => {
  const U = userFor("projswitcher");
  const PROJ = "SwitchTarget";
  await provisionAndLogin(page.request, U, P);

  const initial = (await (await page.request.get(`${BASE}/api/projects`)).json()).projects[0];

  // A non-admin's Project id must be prefixed with <username>-.
  const created = await page.request.post(`${BASE}/api/projects`, {
    data: { projectId: `${U}-target`, name: PROJ },
  });
  expect(created.ok(), "create project").toBeTruthy();
  const projectId = (await created.json()).project.projectId;
  for (const id of [initial.projectId, projectId]) await configureModels(page.request, id);

  await page.goto("/");

  // First wait for the initial Project's sidebar to settle: during this time it fetches the
  // Agent list and lands on the draft page (the brand heading marks the draft page); operating
  // the dropdown midway through would get closed by a subsequent re-render.
  const generalAgent = page.getByText("General Agent").first();
  const draftTitle = page.getByRole("heading", { name: "PenguinHarness" });
  await expect(generalAgent).toBeVisible();
  await expect(draftTitle).toBeVisible();

  // Switch to this newly created Project (a different id: takes the normal switch path).
  const byName = page.getByRole("button", { name: PROJ });
  await page.getByRole("button", { name: U }).first().click(); // the initial Project's display name defaults to the username
  await byName.first().click();

  // Wait for the new Project's sidebar to settle too (Agent list + draft page).
  await expect(generalAgent).toBeVisible();
  await expect(draftTitle).toBeVisible();

  // The key action: click this "currently selected" Project again in the dropdown.
  await byName.first().click(); // the top trigger button (currently displaying PROJ)
  await expect(byName).toHaveCount(2); // the trigger button + the same-named item in the menu
  await byName.nth(1).click();

  // The regression point: both the Agent and the draft page are still there (before the fix,
  // these two assertions would fail — the sidebar gets cleared and stuck in loading).
  await expect(generalAgent).toBeVisible();
  await expect(draftTitle).toBeVisible();

  // —— Regression (#74 comment): switching Project on the plugin library page must not leave
  // installation state from the previous Project —— both Projects' default_agent share the same
  // id (agentId is the page state table's key): first uninstall the Default RSI Toolkit's one
  // skill from the current (target) Project via the API, then switch over from the initial
  // Project's plugin library page — before the fix, the old Project's snapshot would overwrite
  // the freshly fetched data, so the guide would always show "Installed."
  const del = await page.request.delete(
    `${BASE}/api/projects/${projectId}/agents/default_agent/skills/agent-optimization`,
  );
  expect(del.ok(), "uninstall agent-optimization on target project").toBeTruthy();

  // Switch back to the initial Project, populating the plugin library page's snapshot (default_agent has everything preinstalled -> Installed).
  await byName.first().click();
  await page.getByRole("button", { name: U }).first().click();
  await expect(generalAgent).toBeVisible();
  // The plugin market is a system app: the App Center's tile opens it.
  await page.getByRole("link", { name: "应用中心" }).click();
  await page.locator('li[data-app="system_agent/plugins"] > button').click();
  await expect(page).toHaveURL(/\/plugins$/);
  // agent-optimization is the Default RSI Toolkit's only skill. The market row opens its detail,
  // which lists the Agents that carry it and lets the owner remove each copy.
  const openDetail = () =>
    page.locator('[data-plugin="default-rsi-toolkit"] [data-store-open]').click();
  const installedOn = page.locator("[data-installed-on]");
  await openDetail();
  await expect(
    installedOn.getByRole("button", { name: "从 Agent 移除 · General Agent", exact: true }),
  ).toHaveCount(1);
  await page.keyboard.press("Escape");

  // Staying on the plugin library page while switching to target: the same-named default_agent
  // no longer carries it, so the row reads Install and the detail lists no Agent.
  await page.getByRole("button", { name: U }).first().click();
  await byName.first().click();
  await expect(
    page.locator('[data-plugin="default-rsi-toolkit"] [data-market-action="install"]'),
  ).toBeVisible();
  await openDetail();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "安装 default-rsi-toolkit", exact: true }),
  ).toBeVisible();
  await expect(installedOn).toHaveCount(0);
  await page.keyboard.press("Escape");
});

test("a late Agent list of the Project just left never shows under the new one", async ({
  page,
}) => {
  const { a, agentsOf } = await twoProjects(page.request, userFor("projlate"));
  const frames = await watchSocket(page);
  const bad = watchProjectAgentPairs(page, agentsOf, frames);
  await page.addInitScript((projectId) => {
    localStorage.setItem("penguin.lastProjectId", projectId);
  }, a);

  // Release precisely the first A list after B renders, even on a slow runner.
  const agentsPath = `/api/projects/${a}/agents`;
  const firstCall = frames.nextCall((call) => call.path === agentsPath);
  const gate = Promise.withResolvers();
  frames.slowDown(async (call) => {
    if (call.path === agentsPath) {
      frames.slowDown(null);
      await gate.promise;
    }
    return 0;
  });

  const main = page.getByRole("main");
  await page.goto("/agents");
  const held = await firstCall;
  const lateAnswer = frames.nextAnswer((call) => call.id === held.id);
  try {
    await switchProject(page, "Alpha Project", "Beta Project");
    await expect(main.getByText("Beta Agent", { exact: true })).toBeVisible();
  } finally {
    gate.resolve();
  }
  await lateAnswer;
  await page.waitForTimeout(1_500);
  await expect(main.getByText("Beta Agent", { exact: true })).toBeVisible();
  await expect(main.getByText("Alpha Agent", { exact: true })).toHaveCount(0);
  expect(bad).toEqual([]);
});

test("on a slow machine, quick Project switches keep each Project's Agents and conversation apart", async ({
  page,
}) => {
  test.setTimeout(180_000);
  const user = userFor("projslow");
  const { a, b, sessions, agentsOf } = await twoProjects(page.request, user);
  const frames = await watchSocket(page);
  const bad = watchProjectAgentPairs(page, agentsOf, frames);
  await page.addInitScript(
    ({ a, b, user }) => {
      localStorage.setItem("penguin.lastProjectId", a);
      // B's new-chat draft remembers A's Agent, as one written while A's Agents leaked into B.
      localStorage.setItem(
        `penguin.chatDraft.${user}.${b}`,
        JSON.stringify({ agentId: "alpha_only" }),
      );
    },
    { a, b, user },
  );

  // A slow machine: renders and effects lag behind the network, and every API answer arrives
  // 100–800 ms late, in an order the seed fixes, so lists of the two Projects cross in flight.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 6 });
  const random = seededRandom(20261015);
  frames.slowDown(() => 100 + Math.floor(random() * 700));

  const conversationOf = (projectId) => new RegExp(`/chat/(${sessions[projectId]}|new)$`);
  await page.goto(`/chat/${sessions[a]}`);
  await expect(page.getByRole("button", { name: "Alpha Project", exact: true })).toBeVisible({
    timeout: 30_000,
  });
  await expect(page).toHaveURL(new RegExp(`/chat/${sessions[a]}$`));

  for (let round = 0; round < 3; round += 1) {
    // A→B→A→B with each click landing while the previous switch is still loading.
    await switchProject(page, "Alpha Project", "Beta Project");
    await switchProject(page, "Beta Project", "Alpha Project");
    await switchProject(page, "Alpha Project", "Beta Project");
    await expect(page).toHaveURL(conversationOf(b), { timeout: 30_000 });
    // And back to A, which settles on A's own conversation again.
    await switchProject(page, "Beta Project", "Alpha Project");
    await expect(page).toHaveURL(conversationOf(a), { timeout: 30_000 });
  }

  // The Agents page of each Project lists its own Agent and never the other's.
  await page.getByRole("link", { name: "智能体" }).click();
  const main = page.getByRole("main");
  await expect(main.getByText("Alpha Agent", { exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(main.getByText("Beta Agent", { exact: true })).toHaveCount(0);
  await switchProject(page, "Alpha Project", "Beta Project");
  await switchProject(page, "Beta Project", "Alpha Project");
  await switchProject(page, "Alpha Project", "Beta Project");
  await expect(main.getByText("Beta Agent", { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3_000);
  await expect(main.getByText("Beta Agent", { exact: true })).toBeVisible();
  await expect(main.getByText("Alpha Agent", { exact: true })).toHaveCount(0);

  // A new chat in B starts from its remembered draft, which names A's Agent.
  await page.getByRole("button", { name: "新建对话" }).first().click();
  await expect(page).toHaveURL(/\/chat\/new$/);
  await expect(page.getByRole("heading", { name: "PenguinHarness" })).toBeVisible({
    timeout: 30_000,
  });
  await page.waitForTimeout(3_000);

  // The cost center, opened on A's Agent by its deep link (an in-app navigation), then B.
  await switchProject(page, "Beta Project", "Alpha Project");
  const filtered = frames.nextCall((call) => {
    const url = new URL(call.path, BASE);
    return (
      url.pathname === `/api/projects/${a}/usage` &&
      url.searchParams.get("agentId") === "alpha_only"
    );
  });
  await page.evaluate(() => {
    const idx = (window.history.state?.idx ?? 0) + 1;
    window.history.pushState({ usr: null, key: "e2e", idx }, "", "/usage?agentId=alpha_only");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await expect(page).toHaveURL(/\/usage\?agentId=alpha_only$/);
  await filtered;
  await switchProject(page, "Alpha Project", "Beta Project");
  await page.waitForTimeout(3_000);

  expect(bad).toEqual([]);
});

test("switching Projects leaves the open workbench in its Project", async ({ page }) => {
  await twoProjects(page.request, userFor("focusboard"));
  const key = "default_agent/images";
  const tile = page.locator(`li[data-app="${key}"] > button`).first();
  const row = page.locator(`[data-app-row="${key}"]`);
  await page.goto("/apps");
  for (const [from, to] of [
    ["Alpha Project", "Beta Project"],
    ["Beta Project", "Alpha Project"],
  ]) {
    await tile.click();
    await expect(row).toBeVisible();
    await expect(page).toHaveURL(BASE + "/apps?app=default_agent%2Fimages");
    await switchProject(page, from, to);
    await expect(page.getByRole("button", { name: to, exact: true })).toBeVisible();
    await expect(page).toHaveURL(BASE + "/apps");
    await expect(row).toHaveCount(0);
    await page.reload();
    await expect(tile).toBeVisible();
    await expect(row).toHaveCount(0);
  }
});

test("a late delete cannot close another Project's dirty settings", async ({ page }) => {
  const { a } = await twoProjects(page.request, userFor("delayed"));
  const socket = await watchSocket(page);
  await page.goto("/apps");
  const button = (name) => page.getByRole("button", { name, exact: true });
  const settings = async (label) => {
    await button(label).click();
    await page.getByText("Project 设置", { exact: true }).first().click();
  };
  await settings("Alpha Project");
  const path = "/api/projects/" + a;
  const gate = Promise.withResolvers();
  socket.answer("DELETE", path, async () => {
    await gate.promise;
    const response = await page.request.delete(BASE + path);
    expect(response.status()).toBe(204);
    return { status: 204, body: null };
  });
  const sent = socket.nextCall((c) => c.method === "DELETE" && c.path === path);
  await button("删除").first().click();
  await button("删除").last().click();
  await sent;
  await page.goBack();
  await expect(page.getByRole("textbox", { name: "显示名", exact: true })).toHaveCount(0);
  await switchProject(page, "Alpha Project", "Beta Project");
  await settings("Beta Project");
  const name = page.getByRole("textbox", { name: "显示名", exact: true });
  await name.fill("B pending");
  const refreshed = socket.nextAnswer((c) => c.method === "GET" && c.path === "/api/projects");
  gate.resolve();
  await refreshed;
  await expect(page.getByText(/这是当前账号最后一个 Project/)).toBeVisible();
  await expect(name).toHaveValue("B pending");
  await page.keyboard.press("Escape");
  await button("继续编辑").click();
  await expect(name).toHaveValue("B pending");
});

test("Back during the post-create list refresh leaves the choice to the user", async ({ page }) => {
  await twoProjects(page.request, "latecreate");
  const socket = await watchSocket(page);
  await page.goto("/apps");
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Alpha Project").click();
  await page.getByText("新建 Project", {exact:true}).first().click();
  const fields=page.getByRole("dialog").getByRole("textbox");
  await fields.first().fill("Late Studio");
  await fields.last().fill("late_studio");
  const gate = Promise.withResolvers();
  socket.answer("GET", "/api/projects", async () => {
    await gate.promise;
    return {status:200,body:await (await page.request.get(BASE+"/api/projects")).json()};
  });
  const sent=socket.nextCall(c=>c.method==="GET" && c.path==="/api/projects");
  await button("创建").click();
  await sent;
  await page.goBack();
  await expect(page).not.toHaveURL(/newProject=1/);
  await switchProject(page,"Alpha Project","Beta Project");
  gate.resolve();
  await button("Beta Project").click();
  await expect(page.getByText("Late Studio",{exact:true}).first()).toBeVisible();
  await expect(button("Beta Project")).toBeVisible();
});
test("new project demo",async({page})=>{
 await twoProjects(page.request,'democreate')
 await page.goto('/apps')
 const button=name=>page.getByRole('button',{name,exact:true})
 await button("Alpha Project").click()
 await page.getByText("新建 Project",{exact:true}).first().click()
 await expect(page).toHaveURL(/newProject=1/)
 const fields=page.getByRole('dialog').getByRole('textbox')
 await fields.first().fill("Summer Studio")
 await fields.last().fill("summer_studio")
 await button("创建").click()
 await expect(button("Summer Studio")).toBeVisible()
 await expect(page).not.toHaveURL(/newProject=1/)
})

test("Project chat defaults and model save together, including after a refused Save", async ({ page }) => {
  const { a } = await twoProjects(page.request, userFor("chatprefs"));
  const models = ["claude-4-8", "claude-4-8-mini"];
  await configureModels(page.request, a, models);
  const url = BASE + "/api/projects/" + a + "/chat-defaults";
  const read = async () => ok(await page.request.get(url), "read new-chat defaults");
  const previous = await read();
  const socket = await watchSocket(page);
  await page.goto("/apps?projectSettings=general");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "默认值" }).click();
  await expect(page).toHaveURL(BASE + "/apps?projectSettings=defaults");
  await dialog.locator('button[aria-haspopup="listbox"]').first().click();
  await page.getByRole("option", { name: "Alpha Agent" }).click();
  await dialog.getByRole("button", { name: "选择模型" }).click();
  await page.getByPlaceholder(/搜索模型/).fill("mini");
  await page.getByRole("button", { name: /claude-4-8-mini/ }).click();
  expect(await read()).toEqual(previous);

  // The model disappears while the dialog is open. Neither choice should land.
  await configureModels(page.request, a);
  const save = dialog.getByRole("button", { name: "保存", exact: true });
  const results = [];
  socket.onAnswer((answer, call) => {
    if (call.method === "PUT") results.push([call.path, answer.status]);
  });
  await save.click();
  await expect.poll(() => results.some(([, status]) => status === 400)).toBe(true);
  expect(await read()).toEqual(previous);
  expect(results).toEqual([[`/api/projects/${a}/chat-defaults`, 400]]);
  await expect(save).toBeEnabled();
  await configureModels(page.request, a, models);
  await save.click();
  await expect.poll(async () => read()).toMatchObject({
    agentId: "alpha_only",
    defaultModel: { provider: "custom", modelId: models[1] },
  });
  expect(results).toHaveLength(2);
  await page.goto("/chat/new");
  await expect(page.getByLabel("选择 Agent")).toContainText("Alpha Agent");
  await expect(page.getByRole("button", { name: "选择模型" })).toContainText(models[1]);
});
