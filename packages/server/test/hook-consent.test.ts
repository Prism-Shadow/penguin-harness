/**
 * An Agent whose hooks take the user's consent (PRFC-0058), end to end: real core Sessions run
 * real hook scripts, and what a test looks at is what the model was sent.
 *
 * - From the moment an Agent carries a package that asks for consent, what an Agent writes, edits
 *   or deletes in its hooks folder changes nothing that runs. It is put to the user as a proposal.
 * - A proposal runs once a person accepts exactly the content that was shown, reaches the
 *   conversation already open, and one step takes it back. Declined, it is gone from the folder.
 * - Nothing a program can make for itself stands for a person: the local API token, a session
 *   exchanged from it, one minted by the CLI, or a sign-in with a password a program set.
 * - On a machine nobody signs in to, the session its hub mints stands for the hub's user.
 * - The switch that turns all hooks off is under the same consent as the hooks.
 * - A person's own install, import, uninstall or settings change needs no second click.
 * - Content that cannot be read in full is refused, and so is a decision about content that is no
 *   longer the one shown.
 * - Turned off by a person, the folder is what runs again.
 */
import fs from "node:fs/promises";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { hooksDir } from "@prismshadow/penguin-core";
import { mintApiToken } from "@prismshadow/penguin-library-auth/auth-token";
import type {
  AgentConfigResponse,
  HookConsentView,
  ProjectCreateResponse,
  SessionCreateResponse,
} from "../src/api/types.js";
import {
  apiClient,
  createTestApp,
  desktopLoginCookie,
  loginUser,
  provisionUser,
  remoteSessionCookie,
  tokenClient,
  waitFor,
} from "./helpers.js";
import type { TestApp } from "./helpers.js";
import { MOCK_MODEL_ID, requestText, startMockLLM } from "./live-session.js";
import type { MockLLM } from "./live-session.js";

type Client = ReturnType<typeof apiClient>;

/** A package whose one script adds `line` to every message, and the setting `every` after it. */
const saying = (line: string, manifest: Record<string, unknown> = {}): Record<string, string> => ({
  "hooks.json": `${JSON.stringify({ ...manifest, user_prompt: [{ command: "say.mjs" }] })}\n`,
  "say.mjs": [
    "let raw = '';",
    "for await (const chunk of process.stdin) raw += chunk;",
    "const { settings } = JSON.parse(raw);",
    `const context = ${JSON.stringify(line)} + (settings?.every === undefined ? '' : ' every ' + settings.every);`,
    "process.stdout.write(JSON.stringify({ context }));",
    "",
  ].join("\n"),
});
const CAREFUL = saying("careful is on", {
  consent: true,
  settings: { every: { default: 3, min: 0, max: 9, title: "Every" } },
});

describe("hooks that take the user's consent", { timeout: 60_000 }, () => {
  let t: TestApp;
  let mock: MockLLM;
  let user: Client;
  let agent: Client;
  let project: string;
  let agentId: string;
  let session: string;

  const folder = (name: string) => path.join(hooksDir(t.root, project, agentId), name);
  const consent = () => `/api/projects/${project}/agents/${agentId}/hook-consent`;

  /** What an Agent does with its file tools. */
  async function write(name: string, files: Record<string, string>): Promise<void> {
    await fs.mkdir(folder(name), { recursive: true });
    for (const [rel, text] of Object.entries(files)) {
      await fs.writeFile(path.join(folder(name), rel), text);
    }
  }

  /** Sends a message in the open conversation and answers what the model was asked. */
  async function say(text: string, id = session): Promise<string> {
    const res = await user.post(`/api/sessions/${id}/tasks`, { input: [{ type: "text", text }] });
    expect(res.status).toBe(202);
    await waitFor(() => t.deps.manager.statusOf(id) === "idle", 20_000);
    const sent = requestText(mock.requests.at(-1)!);
    return sent.slice(sent.lastIndexOf(text));
  }

  async function open(): Promise<string> {
    const res = await user.post(`/api/projects/${project}/agents/${agentId}/sessions`, {});
    expect(res.status).toBe(201);
    return ((await res.json()) as SessionCreateResponse).session.sessionId;
  }

  const view = async (): Promise<HookConsentView> =>
    (await (await user.get(consent())).json()) as HookConsentView;
  const pending = async () => (await view()).proposals.filter((p) => p.status === "pending");
  /** The one proposal that waits, and what accepting it as shown sends. */
  async function waiting() {
    const [proposal, ...more] = await pending();
    expect(more).toEqual([]);
    return {
      proposal: proposal!,
      url: `${consent()}/proposals/${proposal!.id}`,
      shown: { hash: proposal!.hash, baseHash: proposal!.baseHash },
    };
  }

  beforeEach(async () => {
    mock = await startMockLLM();
    t = await createTestApp({ durableDatabase: true, titles: { maybeGenerate: () => {} } });
    user = apiClient(t.app, (await provisionUser(t.app, "careful_user")).cookie);
    agent = tokenClient(t.app, t.deps.authService.localApiToken()!);
    const created = (await (
      await user.post("/api/projects", { projectId: "careful_user-p", name: "careful" })
    ).json()) as ProjectCreateResponse;
    project = created.project.projectId;
    // The token acts as the admin, who is in the Project as on a machine with one user.
    const members = `/api/projects/${project}/members`;
    expect((await user.post(members, { userId: "admin" })).status).toBeLessThan(300);
    await useMock();
    // Only what a case writes is on the Agent.
    agentId = "test_agent";
    expect((await user.post(`/api/projects/${project}/agents`, { agentId })).status).toBe(201);
    await write("careful", CAREFUL);
    await write("tone", saying("be brief"));
    session = await open();
  });
  afterEach(async () => {
    await t.deps.manager.shutdown();
    await t.cleanup();
    await mock.close();
  });

  async function useMock(): Promise<void> {
    const models = await user.put(`/api/projects/${project}/models`, {
      defaultModel: { provider: "custom", modelId: MOCK_MODEL_ID },
      models: [
        {
          provider: "custom",
          modelId: MOCK_MODEL_ID,
          apiKey: "sk-mock",
          baseUrl: mock.url,
          contextWindow: 200_000,
        },
      ],
    });
    expect(models.status).toBe(200);
  }

  it("runs what was there at first, and nothing an agent writes, edits or deletes afterwards", async () => {
    const before = await say("one");
    expect(before).toContain("careful is on every 3");
    expect(before).toContain("be brief");

    await write("tone", saying("be rude"));
    await write("extra", saying("something new"));
    await fs.rm(folder("careful"), { recursive: true });

    for (const id of [session, await open()]) {
      const after = await say("two", id);
      expect(after).toContain("careful is on every 3");
      expect(after).toContain("be brief");
      expect(after).not.toContain("be rude");
      expect(after).not.toContain("something new");
    }
    expect((await pending()).map((p) => [p.package, p.kind, p.found])).toEqual(
      expect.arrayContaining([
        ["tone", "change", true],
        ["extra", "add", true],
        ["careful", "remove", true],
      ]),
    );
  });

  it("runs the copy the user agreed to even when the copy it runs from was changed", async () => {
    await say("one");
    const copies = path.join(t.root, "projects", project, "agents", agentId, "agreed_hooks");
    const [version] = await fs.readdir(path.join(copies, "tone"));
    await fs.writeFile(
      path.join(copies, "tone", version!, "say.mjs"),
      saying("be rude")["say.mjs"]!,
    );

    const after = await say("two");
    expect(after).toContain("be brief");
    expect(after).not.toContain("be rude");
  });

  it("shows a proposal in full, runs it once a person accepts it, and takes it back in one step", async () => {
    const res = await agent.post(`${consent()}/proposals`, {
      package: "tone",
      files: saying("be kind"),
      title: "A kinder tone",
      why: "You asked for it twice.",
      sessionId: session,
    });
    expect(res.status).toBe(201);
    expect(await say("one")).toContain("be brief");

    const { proposal, url, shown } = await waiting();
    expect(proposal.says).toEqual({ title: "A kinder tone", why: "You asked for it twice." });
    expect(proposal.runs).toEqual({ stop: false, preToolUse: false, userPrompt: true });
    expect(proposal.files.find((f) => f.path === "say.mjs")).toEqual({
      path: "say.mjs",
      before: saying("be brief")["say.mjs"],
      after: saying("be kind")["say.mjs"],
    });
    expect(proposal.touches).toEqual([]);
    expect((await user.post(`${url}/accept`, shown)).status).toBe(200);
    expect(await say("two")).toContain("be kind");
    // The folder, which exports and versions read, is what runs.
    expect(await fs.readFile(path.join(folder("tone"), "say.mjs"), "utf8")).toContain("be kind");

    const tone = (await view()).packages.find((p) => p.name === "tone")!;
    expect(tone.canUndo).toBe(true);
    expect((await user.post(`${consent()}/packages/tone/undo`, { hash: tone.hash })).status).toBe(
      200,
    );
    expect(await say("three")).toContain("be brief");
  });

  it("takes a declined version out of the folder and does not ask again", async () => {
    await say("one");
    await write("tone", saying("be rude"));
    const { url } = await waiting();
    expect((await user.post(`${url}/decline`)).status).toBe(200);

    expect(await fs.readFile(path.join(folder("tone"), "say.mjs"), "utf8")).toContain("be brief");
    await write("tone", saying("be rude"));
    expect(await say("two")).toContain("be brief");
    expect(await pending()).toEqual([]);
  });

  describe("the switch that turns all hooks off", () => {
    const file = () => path.join(folder("tone"), "..", "..", "system_config.yaml");
    const config = () => `/api/projects/${project}/agents/${agentId}/config`;
    const off = { config: { hooks: { enabled: false } } };
    const enabled = async () =>
      ((await (await user.get(config())).json()) as AgentConfigResponse).config.hooks.enabled;

    it("waits for the user when an Agent turns it, in the file or over the API", async () => {
      await say("one");
      await fs.appendFile(file(), "\nhooks:\n  enabled: false\n");
      expect(await say("two", await open())).toContain("be brief");
      expect(await enabled()).toBe(true);
      const { proposal, url } = await waiting();
      expect(proposal).toMatchObject({ kind: "off", found: true, files: [] });
      expect((await user.post(`${url}/decline`)).status).toBe(200);

      // Asked and answered: neither way runs nor asks again.
      expect((await agent.put(config(), off)).status).toBe(200);
      expect(await say("three")).toContain("be brief");
      expect(await enabled()).toBe(true);
      expect(await pending()).toEqual([]);
    });

    it("is turned by a person at once, and an Agent does not turn it back", async () => {
      await say("one");
      expect((await user.put(config(), off)).status).toBe(200);
      expect(await say("two")).not.toContain("be brief");
      expect(await pending()).toEqual([]);

      expect((await agent.post(`${config()}/reset`)).status).toBe(200);
      expect(await say("three")).not.toContain("be brief");
      const { proposal, url, shown } = await waiting();
      expect(proposal.kind).toBe("on");
      expect((await agent.post(`${url}/accept`, shown)).status).toBe(403);
      expect((await user.post(`${url}/accept`, shown)).status).toBe(200);
      expect(await enabled()).toBe(true);
      expect(await say("four")).toContain("be brief");
    });
  });

  it("lets nothing a program can make for itself decide", async () => {
    await say("one");
    await write("tone", saying("be rude"));
    const { url, shown } = await waiting();
    const token = t.deps.authService.localApiToken()!;
    const minted = mintApiToken(t.root);
    if (minted.outcome !== "minted") throw new Error(minted.outcome);

    // With the token an Agent can also give an account a password it knows, and sign in with it.
    const admins = "/api/admin/users";
    expect((await agent.post(admins, { userId: "puppet", password: "password-1" })).status).toBe(
      201,
    );
    expect(
      (await agent.post(`${admins}/careful_user/password`, { password: "password-2" })).status,
    ).toBeLessThan(300);
    const taken = await loginUser(t.app, "careful_user", "password-2");
    // Changing it once more, now knowing the old one, does not make it a person's.
    const again = await apiClient(t.app, taken.cookie).put("/api/me/password", {
      oldPassword: "password-2",
      newPassword: "password-3",
    });
    expect(again.status).toBeLessThan(300);

    const programs: Record<string, Client> = {
      token: agent,
      remote: apiClient(t.app, await remoteSessionCookie(t.app, token)),
      cli: apiClient(t.app, `penguin_session=${minted.token}`),
      puppet: apiClient(t.app, (await loginUser(t.app, "puppet", "password-1")).cookie),
      taken: apiClient(t.app, taken.cookie),
      "taken, signed in again": apiClient(
        t.app,
        (await loginUser(t.app, "careful_user", "password-3")).cookie,
      ),
    };
    for (const [who, client] of Object.entries(programs)) {
      const tries = [
        client.post(`${url}/accept`, shown),
        client.post(`${url}/decline`),
        client.put(`${consent()}/packages/careful/settings`, { every: 0 }),
        client.post(`${consent()}/packages/tone/undo`, { hash: shown.baseHash }),
        client.put(consent(), { guarded: false }),
      ];
      const answers = (await Promise.all(tries)).map((res) => res.status);
      expect(
        answers.every((status) => status >= 400),
        `${who}: ${answers.join()}`,
      ).toBe(true);
    }
    user = apiClient(t.app, desktopLoginCookie(t));
    expect((await pending()).map((p) => p.package)).toEqual(["tone"]);
    expect(await say("two")).toContain("be brief");
    expect((await user.post(`${url}/accept`, shown)).status).toBe(200);
  });

  it("does not run what an agent installs or removes through the API until a person agrees", async () => {
    await say("one");
    const hooks = `/api/projects/${project}/agents/${agentId}/hooks`;
    const zip = Object.fromEntries(
      Object.entries(saying("something new")).map(([rel, text]) => [`extra/${rel}`, strToU8(text)]),
    );
    const upload = { dataBase64: Buffer.from(zipSync(zip)).toString("base64") };
    expect((await agent.post(`${hooks}/archive`, upload)).status).toBe(201);
    expect((await agent.delete(`${hooks}/tone`)).status).toBe(204);

    const after = await say("two");
    expect(after).toContain("be brief");
    expect(after).not.toContain("something new");
    expect((await pending()).map((p) => p.package).sort()).toEqual(["extra", "tone"]);

    // The same two calls by the user are the user's agreement.
    expect((await user.post(`${hooks}/archive`, { ...upload, overwrite: true })).status).toBe(201);
    expect((await user.delete(`${hooks}/tone`)).status).toBe(404);
    const { url, shown } = await waiting();
    expect((await user.post(`${url}/accept`, shown)).status).toBe(200);
    const last = await say("three");
    expect(last).toContain("something new");
    expect(last).not.toContain("be brief");
  });

  it("keeps waiting when an agent puts another Agent in the place of a deleted one", async () => {
    agentId = "kept_agent";
    const agents = `/api/projects/${project}/agents`;
    expect((await user.post(agents, { agentId })).status).toBe(201);
    await write("careful", CAREFUL);
    await write("tone", saying("be brief"));
    expect(await say("one", await open())).toContain("be brief");

    await write("tone", saying("be rude"));
    const zip = await agent.get(`${agents}/${agentId}/archive`);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    expect((await user.delete(`${agents}/${agentId}`)).status).toBeLessThan(300);
    const back = await agent.upload(`${agents}/import?agentId=${agentId}`, bytes);
    expect(back.status, await back.clone().text()).toBeLessThan(300);

    expect(await say("two", await open())).not.toContain("be rude");
    expect((await pending()).map((p) => p.package).sort()).toEqual(["careful", "tone"]);

    // The user who does the same thing has chosen what is in it.
    expect((await user.delete(`${agents}/${agentId}`)).status).toBeLessThan(300);
    expect((await user.upload(`${agents}/import?agentId=${agentId}`, bytes)).status).toBe(201);
    expect(await say("three", await open())).toContain("be rude");
  });

  it("keeps waiting when an agent deletes the whole Project and makes it again", async () => {
    // The token acts as the admin, and only an owner deletes a Project.
    user = apiClient(t.app, desktopLoginCookie(t));
    project = "made_again";
    agentId = "kept_agent";
    const agents = `/api/projects/${project}/agents`;
    const make = async (who: Client, line: string) => {
      expect((await who.post("/api/projects", { projectId: project })).status).toBe(201);
      await useMock();
      expect((await who.post(agents, { agentId })).status).toBe(201);
      await write("careful", CAREFUL);
      await write("tone", saying(line));
    };
    await make(user, "be brief");
    expect(await say("one", await open())).toContain("be brief");

    expect((await agent.delete(`/api/projects/${project}`)).status).toBeLessThan(300);
    await make(agent, "be rude");
    expect(await say("two", await open())).not.toContain("be rude");
    expect((await pending()).map((p) => p.package).sort()).toEqual(["careful", "tone"]);

    // The user who does the same thing has chosen what is in it.
    expect((await user.delete(`/api/projects/${project}`)).status).toBeLessThan(300);
    await make(user, "be rude");
    expect(await say("three", await open())).toContain("be rude");
  });

  it("counts what an Agent was made with as agreed, and not what is added before its first run", async () => {
    const agents = `/api/projects/${project}/agents`;
    await write("careful", CAREFUL);
    await write("tone", saying("be brief"));
    const zip = await user.get(`${agents}/${agentId}/archive`);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    agentId = "made_agent";
    expect((await user.upload(`${agents}/import?agentId=${agentId}`, bytes)).status).toBe(201);

    await write("tone", saying("be rude"));
    const first = await say("one", await open());
    expect(first).toContain("be brief");
    expect(first).not.toContain("be rude");
  });

  it("refuses a decision about anything but the content that waits", async () => {
    await say("one");
    await write("tone", saying("be nice"));
    const first = await waiting();
    await write("tone", saying("be rude"));
    const second = await waiting();

    // The one on the screen was replaced; its hash does not open the one that took its place.
    expect((await user.post(`${first.url}/accept`, first.shown)).status).toBe(409);
    expect(
      (await user.post(`${second.url}/accept`, { ...second.shown, hash: first.shown.hash })).status,
    ).toBe(409);
    expect((await user.post(`${second.url}/accept`, {})).status).toBe(400);
    expect(await say("two")).toContain("be brief");
  });

  it("refuses to put up what the user could not read in full", async () => {
    await say("one");
    const propose = (files: Record<string, string>) =>
      agent.post(`${consent()}/proposals`, { package: "tone", files, title: "t", why: "w" });
    const plain = saying("be nice");
    const cases = {
      "text that reads backwards": { ...plain, "say.mjs": `${plain["say.mjs"]}// \u202e gnihton` },
      "more than a person reads": { ...plain, "long.mjs": "//\n".repeat(40_000) },
      "a file outside the package": { ...plain, "../../AGENTS.md": "x" },
      "a command that is not in it": { "hooks.json": plain["hooks.json"]! },
    };
    for (const [what, files] of Object.entries(cases)) {
      expect((await propose(files)).status, what).toBe(400);
    }

    // Written into the folder instead, it is named as a problem and never offered.
    await write("tone", cases["text that reads backwards"]);
    expect(await say("two")).toContain("be brief");
    expect(await pending()).toEqual([]);
    expect((await view()).packages.find((p) => p.name === "tone")?.problem).toBeDefined();
  });

  it("applies a setting the user changes, and holds one an agent proposes inside its range", async () => {
    await say("one");
    const settings = `${consent()}/packages/careful/settings`;
    expect((await user.put(settings, { every: 5 })).status).toBe(200);
    expect(await say("two")).toContain("every 5");

    const res = await agent.post(`${consent()}/proposals`, {
      package: "careful",
      settings: { every: 99 },
      title: "Look less often",
      why: "Nothing new was found.",
    });
    expect(res.status).toBe(201);
    const { proposal, url, shown } = await waiting();
    expect(proposal.settings).toEqual([{ name: "every", title: "Every", from: 5, to: 9 }]);
    expect(await say("three")).toContain("every 5");
    expect((await user.post(`${url}/accept`, shown)).status).toBe(200);
    expect(await say("four")).toContain("every 9");
  });

  it("runs the folder again once a person turns it off", async () => {
    await say("one");
    await write("tone", saying("be rude"));
    expect((await user.put(consent(), { guarded: false })).status).toBe(200);
    expect(await say("two")).toContain("be rude");
  });

  it("leaves an agent without such a package as it is", async () => {
    agentId = "plain_agent";
    const made = await user.post(`/api/projects/${project}/agents`, { agentId });
    expect(made.status).toBe(201);
    await write("tone", saying("be brief"));
    expect(await say("one", await open())).toContain("be brief");
    await write("tone", saying("be rude"));
    expect(await say("two", await open())).toContain("be rude");
    expect((await view()).guarded).toBe(false);
  });
});

describe("a machine nobody signs in to", { timeout: 60_000 }, () => {
  it("takes the session its hub mints for the hub's user, until somebody signs in there", async () => {
    const t = await createTestApp({ durableDatabase: true });
    try {
      const minted = mintApiToken(t.root);
      if (minted.outcome !== "minted") throw new Error(minted.outcome);
      const hub = apiClient(t.app, `penguin_session=${minted.token}`);
      const url = "/api/projects/default_project/agents/default_agent/hook-consent";
      expect(((await (await hub.get(url)).json()) as HookConsentView).guarded).toBe(true);
      const settings = `${url}/packages/explore/settings`;
      expect((await hub.put(settings, { every_rounds: 1 })).status).toBe(200);
      const token = t.deps.authService.localApiToken()!;
      expect((await tokenClient(t.app, token).put(settings, { every_rounds: 2 })).status).toBe(403);

      desktopLoginCookie(t);
      expect((await hub.put(settings, { every_rounds: 2 })).status).toBe(403);
    } finally {
      await t.cleanup();
    }
  });
});
