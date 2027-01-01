/**
 * The new-user guide's routes (`/api/getting-started`), which the getting-started plugin's server
 * module contributes. The App boots with the plugin loaded from its sources (./plugin.ts); every
 * case has an account of its own, whose own Project is `<name>-default_project`.
 *
 * A step is ticked by a fact, never by a press:
 * - Given a new account, the guide is open with every step it can take undone. Given a key saved
 *   for the default model, a message sent, an installed app, an app of the user's own and a
 *   connected messaging app, each through the product's own routes or on the disk, its step and
 *   no other is done.
 * - Given an app that came with the product, neither app step is done. Given an installed app
 *   whose source was changed, customising is done; loading or hiding it changes nothing.
 * - Given a step seen done, it stays done after its fact is gone.
 * - Given a member who sends a message in someone else's Project, the member's step is done.
 *
 * The self-evolution step:
 * - Given the Self-Evolution Workbench on no Agent of the Project, the step leads to its plugin's
 *   page; on one, to that Agent's Workbench, at the example while the user has not removed it.
 * - Given an evaluation or optimization the user started there at work, the step is running and
 *   leads to its conversation.
 * - Given an optimization of the user's that has come to rest, the step is done. An evaluation
 *   alone, another person's optimization, or a record it cannot read leaves it undone.
 *
 * The guide as the account keeps it:
 * - Given a step skipped, it reads as skipped, and as done once its fact holds.
 * - Given the guide folded, closed or finished, the next request says the same, and a guide put
 *   away lists its steps only when asked. Another account's guide is its own.
 * - Given an account that sent a message before the guide ever asked about it, or one from
 *   before the guide came to a data root in use, the guide starts closed.
 * - Given a malformed change, the answer is 400 and nothing changes; writing the guide through
 *   the prefs is refused, so no step can be ticked by hand.
 *
 * A step someone else has to act for stays in the list and says whose it is, with nowhere to lead:
 * - Given a Project the user does not own on screen, setting up a model and messaging are its
 *   owner's. A Project the user may not open gives no target.
 * - Given a library without an app to install, installing one is an administrator's; for the
 *   administrator who set the product up it leads to an app of the market, undone whatever apps
 *   the first Project came with. Given one in the library, an ordinary account is led to that
 *   one, never to one it could not download.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agentDir, agentStateDir } from "@prismshadow/penguin-core";
import type { PluginLibraryResponse } from "../../src/api/types.js";
import type { GuideResponse, GuideStep, GuideStepId } from "./plugin.js";
import {
  apiClient,
  createTestApp,
  loginAdmin,
  loginUser,
  provisionUser,
  restartTestApp,
} from "../helpers.js";
import type { TestApp } from "../helpers.js";
import { adoptSession, fakeSession, uniqueSessionId } from "../fixtures/session.js";
import { contentTable, writePrefixPackage } from "../plugin-fixtures.js";
import { gettingStartedPlugin } from "./plugin.js";

const AGENT = "default_agent";
const VERSION = "2026.12.22.1";

/** `counter`: a plugin with one app, as the library carries it. It is never loaded here. */
const COUNTER = {
  "package.json": JSON.stringify({ name: "@acme/counter", version: "1.0.0" }),
  "ifaces.json": contentTable("@acme/counter", {
    card: { title: "Counter" },
    workbenches: ["counter"],
  }),
  "workbenches/counter/package.json": JSON.stringify({
    name: "counter",
    version: "1.0.0",
    type: "module",
    penguin: {
      version: VERSION,
      modules: [
        {
          name: "Workbench",
          requires: {},
          provides: {},
          contributes: {
            "WebModule.sessionTabs": [
              {
                id: "counter.main",
                key: "counter",
                title: "Counter",
                titleZh: "计数器",
                renderer: { iframe: { src: "ui/index.html" } },
              },
            ],
          },
          children: [],
        },
      ],
    },
  }),
  "workbenches/counter/index.ts": "export default { modules: {} };\n",
  "workbenches/counter/ui/index.html": "<p>0</p>\n",
};

let t: TestApp;
let accounts = 0;

interface Account {
  id: string;
  projectId: string;
  api: ReturnType<typeof apiClient>;
  /** The guide as the browser reads it, for the account's own Project unless another is named. */
  guide: (projectId?: string, all?: boolean) => Promise<GuideResponse>;
  change: (body: unknown) => Promise<Response>;
}

async function account(prefix = "newcomer"): Promise<Account> {
  accounts += 1;
  const id = `${prefix}_${accounts}`;
  const api = apiClient(t.app, (await provisionUser(t.app, id)).cookie);
  const projectId = `${id}-default_project`;
  return {
    id,
    projectId,
    api,
    guide: async (on = projectId, all = false) => {
      const res = await api.get(`/api/getting-started?projectId=${on}${all ? "&steps=1" : ""}`);
      expect(res.status, await res.clone().text()).toBe(200);
      return (await res.json()) as GuideResponse;
    },
    change: async (body) => await api.patch(`/api/getting-started?projectId=${projectId}`, body),
  };
}

const ok = async (pending: Response | Promise<Response>, status = 200) => {
  const res = await pending;
  expect(res.status, await res.clone().text()).toBe(status);
};
const doneIn = (guide: GuideResponse) =>
  guide.steps.filter((s) => s.state === "done").map((s) => s.id);
const stepOf = (guide: GuideResponse, id: GuideStepId): GuideStep | undefined =>
  guide.steps.find((s) => s.id === id);

/** A conversation in a Project; `sent` when a message is already in it. */
function conversation(projectId: string, sent: boolean): string {
  const session = fakeSession(uniqueSessionId());
  adoptSession(t.deps, session, { projectId, agentId: AGENT, client: "web", hasTrace: sent });
  return session.sessionId;
}

/** The user sends a message; the fake Session writes no Trace, which its runtime would. */
async function send(user: Account, sessionId: string): Promise<void> {
  await ok(
    user.api.post(`/api/sessions/${sessionId}/tasks`, { input: [{ type: "text", text: "hi" }] }),
    202,
  );
  t.deps.sessionsRepo.markHasTrace(sessionId);
}

const workbenchDir = (projectId: string, id: string) =>
  path.join(agentStateDir(t.root, projectId, AGENT), "workbenches", id);

/** An app an Agent wrote: a workbench folder no plugin installed. */
async function writeApp(projectId: string, id: string): Promise<void> {
  const dir = workbenchDir(projectId, id);
  await fs.mkdir(dir, { recursive: true });
  const pkg = JSON.parse(COUNTER["workbenches/counter/package.json"]) as Record<string, unknown>;
  await fs.writeFile(path.join(dir, "package.json"), JSON.stringify({ ...pkg, name: id }));
  await fs.writeFile(path.join(dir, "index.ts"), "export default { modules: {} };\n");
}

const STEPS: GuideStepId[] = ["model", "message", "evolve", "app", "customise", "messaging"];
const listed = (guide: GuideResponse) => guide.steps.map((s) => s.id);

const install = (user: Account, plugin: string) =>
  ok(
    user.api.post(`/api/projects/${user.projectId}/agents/${AGENT}/plugins`, { names: [plugin] }),
    201,
  );

/** The Workbench's own record of the tasks started from it. */
async function workbenchState(projectId: string, state: unknown): Promise<void> {
  await fs.writeFile(
    path.join(workbenchDir(projectId, "benchmark"), "state.json"),
    typeof state === "string" ? state : JSON.stringify(state),
  );
}

describe("the new-user guide", { timeout: 30_000 }, () => {
  beforeAll(async () => {
    t = await createTestApp({ plugins: gettingStartedPlugin(), durableDatabase: true });
    await writePrefixPackage(t.root, "@acme/counter", COUNTER);
  });
  afterAll(async () => {
    await t.cleanup();
  });

  it("opens for a new account with nothing done", async () => {
    const user = await account();
    const guide = await user.guide();
    expect(guide.view).toBe("open");
    expect(listed(guide)).toEqual(STEPS);
    expect(doneIn(guide)).toEqual([]);
  });

  it("leads an ordinary account to an app it can install itself", async () => {
    const user = await account();
    const { groups } = (await (await user.api.get("/api/plugins")).json()) as PluginLibraryResponse;
    const target = stepOf(await user.guide(), "app")?.target?.plugin;
    expect(groups.flatMap((g) => g.plugins).map((p) => p.name)).toContain(target);
  });

  it("ticks the model step once the default model has a key", async () => {
    const user = await account();
    const models = `/api/projects/${user.projectId}/models`;
    await ok(
      user.api.put(`${models}/default`, {
        provider: "deepseek",
        modelId: "deepseek-flash",
        reveal: true,
      }),
    );
    expect(doneIn(await user.guide())).toEqual([]);
    await ok(user.api.put(`${models}/providers/deepseek`, { apiKey: "sk-guide-0001" }));
    expect(doneIn(await user.guide())).toEqual(["model"]);
  });

  it("ticks the message step for whoever sent the message", async () => {
    const owner = await account("owner");
    const member = await account("member");
    await ok(
      owner.api.post(`/api/projects/${owner.projectId}/members`, { userId: member.id }),
      201,
    );
    const sessionId = conversation(owner.projectId, false);
    expect(doneIn(await member.guide())).toEqual([]);
    await owner.guide();
    await send(member, sessionId);
    expect(doneIn(await member.guide())).toEqual(["message"]);
    expect(doneIn(await owner.guide())).toEqual([]);
  });

  it("ticks an installed app, and customising once its source is changed", async () => {
    const user = await account();
    await user.guide();
    await install(user, "counter");
    expect(doneIn(await user.guide())).toEqual(["app"]);
    // Hiding an app rewrites its package.json, which is no change to the app.
    await ok(
      user.api.patch(
        `/api/projects/${user.projectId}/agents/${AGENT}/workbenches/counter/app-center`,
        { show: false },
      ),
    );
    expect(doneIn(await user.guide())).toEqual(["app"]);
    await fs.writeFile(
      path.join(workbenchDir(user.projectId, "counter"), "ui/index.html"),
      "<p>one</p>\n",
    );
    expect(doneIn(await user.guide())).toEqual(["app", "customise"]);
  });

  it("ticks customising for an app of the user's own, and leads there from an installed one", async () => {
    const user = await account();
    // Until then it leads to one the product came with.
    expect(stepOf(await user.guide(), "customise")?.target?.app).toBeDefined();
    await writeApp(user.projectId, "checklist");
    expect(doneIn(await user.guide())).toEqual(["customise"]);

    const other = await account();
    await install(other, "counter");
    expect(stepOf(await other.guide(), "customise")?.target).toMatchObject({
      agentId: AGENT,
      app: { title: "Counter", titleZh: "计数器" },
    });
  });

  it("ticks messaging once an app is connected, and leads to the latest conversation or a first message", async () => {
    const user = await account();
    await user.guide();
    const before = await user.guide();
    expect(stepOf(before, "messaging")?.target).toEqual(stepOf(before, "message")?.target);
    const sessionId = conversation(user.projectId, true);
    expect(stepOf(await user.guide(), "messaging")?.target).toEqual({ sessionId });
    const repo = t.deps.messagingRepo;
    repo.upsert({ sessionId, channel: "telegram", accountId: "1", config: { botToken: "x" } });
    expect(doneIn(await user.guide())).toEqual(["message"]);
    repo.setEnabled(sessionId, "telegram", true);
    expect(doneIn(await user.guide())).toEqual(["message", "messaging"]);
    repo.setEnabled(sessionId, "telegram", false);
    expect(doneIn(await user.guide())).toEqual(["message", "messaging"]);
  });

  it("keeps a skipped step skipped until its fact holds", async () => {
    const user = await account();
    await user.guide();
    await ok(user.change({ skip: "message" }));
    expect(stepOf(await user.guide(), "message")?.state).toBe("skipped");
    conversation(user.projectId, true);
    expect(stepOf(await user.guide(), "message")?.state).toBe("done");
  });

  it("keeps how it is shown, per account", async () => {
    const user = await account();
    const other = await account();
    for (const view of ["folded", "closed", "finished", "open"] as const) {
      await ok(user.change({ view }));
      const guide = await user.guide();
      expect(guide.view).toBe(view);
      expect(guide.steps.length > 0).toBe(view === "open" || view === "folded");
      expect(listed(await user.guide(undefined, true))).toEqual(STEPS);
    }
    expect((await other.guide()).view).toBe("open");
  });

  it("starts closed for an account that has sent a message already", async () => {
    const user = await account();
    conversation(user.projectId, true);
    expect((await user.guide()).view).toBe("closed");
  });

  it("lists all steps for a member, and says which are the Project owner's", async () => {
    const owner = await account("owner");
    const member = await account("member");
    await ok(
      owner.api.post(`/api/projects/${owner.projectId}/members`, { userId: member.id }),
      201,
    );
    const guide = await member.guide(owner.projectId);
    expect(listed(guide)).toEqual(STEPS);
    const theirs = guide.steps.filter((s) => s.needs === "owner");
    expect(theirs.map((s) => s.id)).toEqual(["model", "messaging"]);
    expect(theirs.every((s) => s.target === undefined)).toBe(true);
    const stranger = await account("stranger");
    const seen = await stranger.guide(owner.projectId);
    expect(seen.steps.every((s) => s.target === undefined)).toBe(true);
  });

  it("refuses a malformed change and a step ticked through the prefs", async () => {
    const user = await account();
    const before = await user.guide();
    for (const body of [{}, { view: "party" }, { skip: "everything" }, { done: "model" }]) {
      expect((await user.change(body)).status).toBe(400);
    }
    const prefs = { gettingStarted: { view: "open", skipped: [], done: { model: "2026-12-22" } } };
    expect((await user.api.put("/api/me/prefs", prefs)).status).toBe(400);
    expect(await user.guide()).toEqual(before);
  });

  it("leads to the Workbench's plugin while no Agent of the Project has it", async () => {
    expect(stepOf(await (await account()).guide(), "evolve")).toEqual({
      id: "evolve",
      state: "todo",
      target: { plugin: "rsi-workbench" },
    });
  });

  // Last: it boots the App again.
  it("does not open on an account that was there before the guide", async () => {
    const early = await account("early");
    conversation((await account()).projectId, true);
    // A data root that was in use without the plugin, and then gets it.
    t.deps.db.prepare("DELETE FROM server_settings WHERE key = ?").run("gettingStarted.since");
    t = await restartTestApp(t, { plugins: gettingStartedPlugin() });
    const api = apiClient(t.app, (await loginUser(t.app, early.id, "password-123")).cookie);
    const res = await api.get(`/api/getting-started?projectId=${early.projectId}`);
    expect(((await res.json()) as GuideResponse).view).toBe("closed");
    expect((await (await account()).guide()).view).toBe("open");
  });
});

describe("the new-user guide where no app can be installed yet", { timeout: 60_000 }, () => {
  beforeAll(async () => {
    // As a release: every app it ships is on the Agent already.
    t = await createTestApp({
      plugins: gettingStartedPlugin(),
      durableDatabase: true,
      preinstallRsiWorkbench: true,
    });
  }, 60_000);
  afterAll(async () => {
    await t.cleanup();
  });

  it("opens the Workbench at its example, until the user has removed that", async () => {
    const user = await account();
    const opened = { agentId: AGENT, workbenchId: "benchmark" };
    expect(stepOf(await user.guide(), "evolve")).toEqual({
      id: "evolve",
      state: "todo",
      target: { ...opened, at: "/example-benchmark" },
    });
    const data = path.join(agentDir(t.root, user.projectId, AGENT), "app", "data", "benchmark");
    await fs.mkdir(data, { recursive: true });
    await fs.writeFile(path.join(data, ".seeded"), "{}");
    expect(stepOf(await user.guide(), "evolve")?.target).toEqual(opened);
  });

  it("follows a self-evolution from its evaluation to the end of its optimization", async () => {
    const user = await account();
    // A Project's Agent gets its apps when they are first asked for.
    await user.guide();
    const evolve = async () => stepOf(await user.guide(), "evolve")!;
    const started = async (kind: string) => {
      let finish = () => {};
      const ended = new Promise<void>((resolve) => (finish = resolve));
      const session = fakeSession(uniqueSessionId(), {
        async *run() {
          await ended;
        },
      });
      const { sessionId } = session;
      adoptSession(t.deps, session, { projectId: user.projectId, agentId: AGENT, client: "web" });
      await send(user, sessionId);
      return { task: { sessionId, kind }, finish };
    };

    const evaluation = await started("evaluate");
    await workbenchState(user.projectId, { tasks: [evaluation.task] });
    expect(await evolve()).toEqual({
      id: "evolve",
      state: "running",
      target: { sessionId: evaluation.task.sessionId },
    });
    evaluation.finish();
    await expect.poll(async () => (await evolve()).state).toBe("todo");

    const optimization = await started("optimize");
    await workbenchState(user.projectId, { tasks: [evaluation.task, optimization.task] });
    expect((await evolve()).target).toEqual({ sessionId: optimization.task.sessionId });
    optimization.finish();
    await expect.poll(async () => (await evolve()).state).toBe("done");
  });

  it("counts neither another person's optimization nor a record it cannot read", async () => {
    const user = await account();
    // A Project's Agent gets its apps when they are first asked for.
    await user.guide();
    const theirs = conversation(user.projectId, true);
    const colleague = await account("colleague");
    await ok(
      user.api.post(`/api/projects/${user.projectId}/members`, { userId: colleague.id }),
      201,
    );
    await send(colleague, theirs);
    for (const state of [
      { tasks: [{ sessionId: theirs, kind: "optimize" }] },
      { tasks: [null, { kind: "optimize" }, { sessionId: "gone", kind: "optimize" }] },
      { tasks: "none" },
      "not json",
    ]) {
      await workbenchState(user.projectId, state);
      expect(stepOf(await user.guide(), "evolve")?.state).toBe("todo");
    }
  });

  it("asks an ordinary account to turn to an administrator, who is led to the market", async () => {
    const guide = await (await account()).guide();
    expect(listed(guide)).toEqual(STEPS);
    expect(stepOf(guide, "app")).toEqual({ id: "app", state: "todo", needs: "admin" });

    const admin = apiClient(t.app, (await loginAdmin(t.app)).cookie);
    const { projects } = (await (await admin.get("/api/projects")).json()) as {
      projects: { projectId: string }[];
    };
    const res = await admin.get(`/api/getting-started?projectId=${projects[0]!.projectId}&steps=1`);
    const app = stepOf((await res.json()) as GuideResponse, "app");
    expect(app).toEqual({
      id: "app",
      state: "todo",
      target: { plugin: expect.any(String) as string },
    });
  });
});
