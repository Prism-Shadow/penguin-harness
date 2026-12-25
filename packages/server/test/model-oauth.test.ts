/**
 * Provider key minting (the OAuth-style flow a catalog group declares), through the routes.
 *
 * - The routes: only the owner starts, polls and redeems; the key lands once, as the group's key
 *   every model of the group uses, and the Project's open Session channels hear
 *   credentials_updated; a rejected code reaches the dialog through the poll and touches no
 *   model; a malformed link answers a page. TokenDance's first key offers its DeepSeek Flash
 *   Latest as the default (connect-default-offer.test.ts has the rule) on every done answer of
 *   the poll, like the redeemed code's, and leaves the default as it was. Disconnect (clearing the group key) is all it
 *   takes to undo it: no state of the flow outlives it, and models with their own key keep it.
 * - The redirect receiver answers without a session: the flow id buys a deposit and nothing
 *   more — not for another user, an unknown flow, another Project, a stale or replayed flow,
 *   a HEAD, or a manual flow — and the exemption covers exactly its literal path.
 *
 * No test reaches the network: the exchange endpoint is the suite's fetch fake, standing in for
 * the global fetch in the route cases. The route describes share one app, every case in a
 * Project of its own. The service's own flow — the PKCE derivation, the authorize URL, the code
 * exchange, the flow store, the callback origin and the opened mode — is the model domain
 * package's suite.
 */
import { readFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { APP_URL } from "@prismshadow/penguin-core";
import { presetModelEntries, providerInfo } from "../src/model-catalog/index.js";
import type {
  ModelOAuthCodeResponse,
  ModelOAuthStartResponse,
  ModelOAuthStatusResponse,
  ModelsResponse,
  ProjectCreateResponse,
} from "../src/api/types.js";
import type { ChannelEvent } from "@prismshadow/penguin-library-session/runtime/channel";
import { FLOW_TTL_MS } from "../src/services/model-oauth-service.js";
import { jsonResponse, stubFetch } from "./fixtures/fetch.js";
import type { FetchFake } from "./fixtures/fetch.js";
import { sessionRow } from "./fixtures/session.js";
import { apiClient, createTestApp, provisionUser } from "./helpers.js";
import type { TestApp } from "./helpers.js";

/** The catalog group under test; the flow exists only because this entry declares it. */
const TOKENDANCE = providerInfo("tokendance")!;

/**
 * How many models the minted key lands on — derived from the catalog rather than pinned, so
 * adding a row to this group does not fail three assertions that are not about the count.
 */
const TOKENDANCE_MODELS = presetModelEntries().filter((m) => m.provider === "tokendance").length;

/** The owner's chosen default model, which TokenDance's first key leaves in place. */
const DEEPSEEK_FLASH = { provider: "deepseek", modelId: "deepseek-flash" };
/** What TokenDance's first key offers a new Project. */
const DEFAULT_OFFER = {
  model: { provider: "tokendance", modelId: "deepseek-flash-latest" },
  current: DEEPSEEK_FLASH,
};

/** The route describes' app and the owner of every Project in it. */
let t: TestApp;
let owner: ReturnType<typeof apiClient>;

beforeAll(async () => {
  t = await createTestApp();
  owner = apiClient(t.app, (await provisionUser(t.app, "owner_o")).cookie);
});
afterAll(async () => {
  await t.cleanup();
});

describe("model-oauth routes", () => {
  let member: ReturnType<typeof apiClient>;
  let projectId: string;
  /** The provider's exchange endpoint, standing in for the global fetch. */
  let exchange: FetchFake;
  const exchanges = () =>
    exchange.calls.map((call) => ({
      url: call.url,
      body: JSON.parse(call.body) as Record<string, unknown>,
    }));

  const base = () => `/api/projects/${projectId}/model-oauth`;

  beforeAll(async () => {
    member = apiClient(t.app, (await provisionUser(t.app, "member_m")).cookie);
  });

  // Every case runs its flows against a Project of its own.
  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    const created = (await (
      await owner.post("/api/projects", {
        projectId: `owner_o-td_${projects}`,
        name: "TokenDance project",
      })
    ).json()) as ProjectCreateResponse;
    projectId = created.project.projectId;
    // The default its owner chose (a new Project starts with none).
    expect(
      (await owner.put(`/api/projects/${projectId}/models/default`, DEEPSEEK_FLASH)).status,
    ).toBe(200);
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "member_m" })).status,
    ).toBe(201);
    exchange = stubFetch(() => jsonResponse({ key: "sk-oauth-minted-key-9911" }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("owner starts a flow; a member cannot, and neither can start one for a group with no flow", async () => {
    const res = await owner.post(`${base()}/start`, { provider: "tokendance" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ModelOAuthStartResponse;
    expect(body.flowId).toMatch(/^[A-Za-z0-9_-]+$/);
    const q = new URL(body.authorizeUrl).searchParams;
    expect(q.get("callback_url")).toBe(
      `http://localhost${base()}/callback?flow=${encodeURIComponent(body.flowId)}`,
    );
    expect(q.get("key_name")).toBe("PenguinHarness");
    expect(q.get("app_url")).toBe(APP_URL);
    expect(body.mode).toBe("callback");

    expect((await member.post(`${base()}/start`, { provider: "tokendance" })).status).toBe(403);
    expect((await owner.post(`${base()}/start`, { provider: "deepseek" })).status).toBe(400);
  });

  it("the callback deposits the code and the owner's poll redeems it, writing the group's key, which every model of the group uses", async () => {
    const started = (await (
      await owner.post(`${base()}/start`, { provider: "tokendance" })
    ).json()) as ModelOAuthStartResponse;

    // A subscribed tab of this Project must be told the credentials changed.
    t.deps.sessionsRepo.insert(sessionRow("td-live", { projectId, workspace: t.root }));
    const events: ChannelEvent[] = [];
    t.deps.channels.get("td-live").subscribe((e) => events.push(e));

    const cb = await owner.get(
      `${base()}/callback?flow=${encodeURIComponent(started.flowId)}&code=auth-code-1`,
    );
    expect(cb.status).toBe(200);
    expect(cb.headers.get("content-type")).toContain("text/html");
    const page = await cb.text();
    expect(page).toContain("Back to PenguinHarness");
    // The page tells the user where to look and nothing else.
    expect(page).not.toContain("sk-oauth-minted-key-9911");
    expect(page).not.toContain("auth-code-1");
    expect(page).not.toContain("http://");
    // The receiver only wrote the code onto the flow: no provider was called yet.
    expect(exchanges()).toHaveLength(0);

    // The owner's poll is what redeems it, and it reports the finished flow in the same tick.
    const status = (await (
      await owner.get(`${base()}/${started.flowId}`)
    ).json()) as ModelOAuthStatusResponse;
    expect(status).toEqual({
      status: "done",
      provider: "tokendance",
      applied: TOKENDANCE_MODELS,
      defaultOffer: DEFAULT_OFFER,
    });

    // The exchange spoke the documented protocol, with a verifier this side never published.
    expect(exchanges()).toHaveLength(1);
    expect(exchanges()[0]!.url).toBe(TOKENDANCE.oauth!.exchangeUrl);
    expect(exchanges()[0]!.body.code).toBe("auth-code-1");
    expect(exchanges()[0]!.body.code_challenge_method).toBe("S256");
    expect(String(exchanges()[0]!.body.code_verifier)).toMatch(/^[A-Za-z0-9._~-]{43,128}$/);
    expect(started.authorizeUrl).not.toContain(String(exchanges()[0]!.body.code_verifier));

    const models = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    const group = models.models.filter((m) => m.provider === "tokendance");
    expect(group.length).toBeGreaterThan(0);
    expect(models.providers.tokendance?.apiKeyMasked).toBeTruthy();
    for (const m of group) expect(m.effective.apiKeySource).toBe("provider");
    // The offer is only an offer: the default is the one the Project had.
    expect(models.defaultModel).toEqual(DEEPSEEK_FLASH);
    // Only that group, and never in plaintext.
    expect(
      Object.entries(models.providers)
        .filter(([, connection]) => connection.apiKeyMasked !== undefined)
        .map(([id]) => id),
    ).toEqual(["tokendance"]);
    expect(JSON.stringify(models)).not.toContain("sk-oauth-minted-key-9911");

    // Stored once, for the group — not once per model.
    const cfg = await readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(cfg.match(/sk-oauth-minted-key-9911/g)).toHaveLength(1);

    expect(
      events
        .filter((e) => e.event === "server_event")
        .map((e) => (JSON.parse(e.data) as { type: string }).type),
    ).toContain("credentials_updated");
    // Published by the redeeming poll alone; the ones after it report a finished flow only.
    expect(await (await owner.get(`${base()}/${started.flowId}`)).json()).toEqual({
      status: "done",
      provider: "tokendance",
      defaultOffer: DEFAULT_OFFER,
    });
    expect(
      events.filter(
        (e) =>
          e.event === "server_event" &&
          (JSON.parse(e.data) as { type: string }).type === "credentials_updated",
      ),
    ).toHaveLength(1);

    // Replaying the same callback cannot spend the flow twice.
    const replay = await owner.get(
      `${base()}/callback?flow=${encodeURIComponent(started.flowId)}&code=auth-code-1`,
    );
    expect(replay.status).toBe(400);
    expect(exchanges()).toHaveLength(1);
  });

  it("a rejected code leaves the flow in error, reaches the dialog through the poll, and never touches the models", async () => {
    exchange = stubFetch(() => jsonResponse({ error: "invalid_code" }, 403));
    const started = (await (
      await owner.post(`${base()}/start`, { provider: "tokendance" })
    ).json()) as ModelOAuthStartResponse;
    // The redirect cannot know the exchange will fail — it deposits and says so.
    const cb = await owner.get(`${base()}/callback?flow=${started.flowId}&code=stale`);
    expect(cb.status).toBe(200);
    expect(await cb.text()).toContain("Back to PenguinHarness");

    // The failure surfaces where the dialog is looking, and the flow is left ended, not stuck.
    const status = (await (
      await owner.get(`${base()}/${started.flowId}`)
    ).json()) as ModelOAuthStatusResponse;
    expect(status.status).toBe("error");
    expect(status.error).toBe("code_rejected");
    expect(
      (await (await owner.get(`${base()}/${started.flowId}`)).json()) as ModelOAuthStatusResponse,
    ).toEqual({ status: "error", provider: "tokendance", error: "code_rejected" });

    const models = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;
    for (const connection of Object.values(models.providers)) {
      expect(connection.apiKeyMasked).toBeUndefined();
    }
    for (const m of models.models) expect(m.credential?.apiKeyMasked).toBeUndefined();
  });

  it("Disconnect clears the group key the flow wrote: the group's models stop using it, a model with its own key keeps it, and nothing else of the group changes", async () => {
    const started = (await (
      await owner.post(`${base()}/start`, { provider: "tokendance" })
    ).json()) as ModelOAuthStartResponse;
    await owner.get(`${base()}/callback?flow=${encodeURIComponent(started.flowId)}&code=c-1`);
    expect(
      ((await (await owner.get(`${base()}/${started.flowId}`)).json()) as ModelOAuthStatusResponse)
        .status,
    ).toBe("done");
    // One model keyed to an account of its own.
    const svc = t.deps.projectConfigService;
    const raw = await svc.readRaw(projectId);
    await svc.writeRaw(projectId, {
      ...raw,
      models: (raw.models as Array<Record<string, unknown>>).map((m) =>
        m.provider === "tokendance" && m.model_id === "glm-5.3"
          ? { ...m, api_key: "sk-td-own-row-0017" }
          : m,
      ),
    });
    const connected = (await (
      await owner.get(`/api/projects/${projectId}/models`)
    ).json()) as ModelsResponse;

    const res = await owner.put(`/api/projects/${projectId}/models/providers/tokendance`, {
      clearApiKey: true,
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ModelsResponse;
    const {
      apiKeyMasked: _key,
      createdAt: _createdAt,
      ...connection
    } = connected.providers.tokendance!;
    expect(body.providers.tokendance).toEqual(connection);
    for (const m of body.models.filter((row) => row.provider === "tokendance")) {
      expect(m.effective.apiKeySource, m.modelId).toBe(m.modelId === "glm-5.3" ? "model" : "none");
    }
    const cfg = await readFile(
      path.join(t.root, "projects", projectId, ".project_config.toml"),
      "utf8",
    );
    expect(cfg).not.toContain("sk-oauth-minted-key-9911");
    expect(cfg).toContain("sk-td-own-row-0017");
  });

  it("a malformed callback link answers a page, not a stack trace", async () => {
    const res = await owner.get(`${base()}/callback?flow=&code=`);
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(await res.text()).toContain("This link is incomplete.");
    expect(exchanges()).toHaveLength(0);
  });

  it("manual mode drops the callback and redeems a pasted code instead", async () => {
    const started = (await (
      await owner.post(`${base()}/start`, { provider: "tokendance", mode: "manual" })
    ).json()) as ModelOAuthStartResponse;
    expect(new URL(started.authorizeUrl).searchParams.has("callback_url")).toBe(false);

    const res = await owner.post(`${base()}/${started.flowId}/code`, { code: "pasted-code" });
    expect(res.status).toBe(200);
    const body = (await res.json()) as ModelOAuthCodeResponse;
    expect(body.ok).toBe(true);
    expect(body.applied).toBeGreaterThan(0);
    expect(body.defaultOffer).toEqual(DEFAULT_OFFER);
    expect(exchanges()[0]!.body.code).toBe("pasted-code");

    // Single use here too.
    const again = await owner.post(`${base()}/${started.flowId}/code`, { code: "pasted-code" });
    expect(again.status).toBe(409);
  });

  it("a redirect asked for over plain HTTP on a LAN address opens as manual, says so, and redeems a pasted code", async () => {
    const lan = (apiPath: string) => `http://192.168.1.10:7364${apiPath}`;
    const res = await owner.post(lan(`${base()}/start`), { provider: "tokendance" });
    expect(res.status).toBe(200);
    const started = (await res.json()) as ModelOAuthStartResponse;
    expect(started.mode).toBe("manual");
    const q = new URL(started.authorizeUrl).searchParams;
    expect(q.has("callback_url")).toBe(false);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("code_challenge")).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const redeemed = await owner.post(lan(`${base()}/${started.flowId}/code`), {
      code: "pasted-code",
    });
    expect(((await redeemed.json()) as ModelOAuthCodeResponse).ok).toBe(true);
    expect(exchanges()[0]!.body.code).toBe("pasted-code");
  });

  it("polling and redeeming both refuse a member, and 404 an unknown flow", async () => {
    const started = (await (
      await owner.post(`${base()}/start`, { provider: "tokendance" })
    ).json()) as ModelOAuthStartResponse;
    expect((await member.get(`${base()}/${started.flowId}`)).status).toBe(403);
    expect((await member.post(`${base()}/${started.flowId}/code`, { code: "x" })).status).toBe(403);
    expect((await owner.get(`${base()}/AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`)).status).toBe(
      404,
    );
  });
});

/**
 * The redirect receiver's exemption from the session gate.
 *
 * This is the desktop's whole story: the shell hands every non-app URL to
 * `shell.openExternal`, so the authorization page opens in the *system* browser, and the
 * system browser is redirected back to `http://localhost:<port>` holding no
 * `penguin_session` cookie for it. Behind the gate that was a bare 401 on every desktop
 * authorization while the browser — whose popup is a tab of the session that opened it —
 * completed fine.
 *
 * So the flow id is the credential on this one route, and these cases pin the whole of what
 * it buys. It is bounded twice over: depositing a code is all the route can do — no key
 * reaches a Project until that Project's owner polls — and the deposit itself is one
 * Project, one code, ten minutes, once, callback flows only, GET only. Everything below is
 * asserted with NO cookie unless the case is specifically about a signed-in browser.
 */
describe("model-oauth callback without a session", () => {
  /** A signed-in member of the flow's Project who is not its owner — the closest anyone gets. */
  let stranger: ReturnType<typeof apiClient>;
  let projectId: string;
  let otherProjectId: string;
  /** The provider's exchange endpoint, standing in for the global fetch. */
  let exchange: FetchFake;

  const base = (p = projectId) => `/api/projects/${p}/model-oauth`;
  /** The system browser the provider redirected: a request carrying no cookie at all. */
  const noSession = (apiPath: string, init?: RequestInit) => t.app.request(apiPath, init);
  const startFlow = async (p = projectId): Promise<string> =>
    (
      (await (
        await owner.post(`${base(p)}/start`, { provider: "tokendance" })
      ).json()) as ModelOAuthStartResponse
    ).flowId;
  const callback = (flowId: string, code = "auth-code-1", p = projectId) =>
    `${base(p)}/callback?flow=${encodeURIComponent(flowId)}&code=${code}`;
  /** What the owner's dialog asks for every two seconds — and what redeems a deposited code. */
  const poll = async (flowId: string, p = projectId): Promise<ModelOAuthStatusResponse> =>
    (await (await owner.get(`${base(p)}/${flowId}`)).json()) as ModelOAuthStatusResponse;
  /** Whether the group ended up with a stored key (the group's own; its models follow it). */
  const groupHasKey = async (p = projectId): Promise<boolean> => {
    const models = (await (await owner.get(`/api/projects/${p}/models`)).json()) as ModelsResponse;
    return models.providers.tokendance?.apiKeyMasked !== undefined;
  };

  /** A Project of the owner's. */
  const create = async (id: string): Promise<string> =>
    (
      (await (
        await owner.post("/api/projects", { projectId: id, name: id })
      ).json()) as ProjectCreateResponse
    ).project.projectId;

  // The stranger, and another Project the owner also holds (a flow presented under it stores
  // nothing there, which no case changes), are the describe's; the flow's Project is per case.
  beforeAll(async () => {
    stranger = apiClient(t.app, (await provisionUser(t.app, "stranger_s")).cookie);
    otherProjectId = await create("owner_o-other");
  });

  let projects = 0;
  beforeEach(async () => {
    projects += 1;
    projectId = await create(`owner_o-cb_${projects}`);
    // The default its owner chose (a new Project starts with none).
    expect(
      (await owner.put(`/api/projects/${projectId}/models/default`, DEEPSEEK_FLASH)).status,
    ).toBe(200);
    expect(
      (await owner.post(`/api/projects/${projectId}/members`, { userId: "stranger_s" })).status,
    ).toBe(201);
    exchange = stubFetch(() => jsonResponse({ key: "sk-oauth-minted-key-9911" }));
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("takes the code from the system browser, which carries no cookie, and writes nothing until the owner polls", async () => {
    // The desktop path: nothing but the flow id in the URL.
    const flowId = await startFlow();
    const desktop = await noSession(callback(flowId));
    expect(desktop.status).toBe(200);
    expect(desktop.headers.get("content-type")).toContain("text/html");
    const page = await desktop.text();
    expect(page).toContain("Back to PenguinHarness");
    // Says nothing but where to look, session or no session.
    expect(page).not.toContain("sk-oauth-minted-key-9911");
    expect(page).not.toContain("auth-code-1");

    // Nothing was redeemed and nothing was stored: the route has no such authority.
    expect(exchange.calls).toHaveLength(0);
    expect(await groupHasKey()).toBe(false);

    // The owner's own poll is what spends the code and lands the key.
    expect(await poll(flowId)).toEqual({
      status: "done",
      provider: "tokendance",
      applied: TOKENDANCE_MODELS,
      defaultOffer: DEFAULT_OFFER,
    });
    expect(exchange.calls).toHaveLength(1);
    expect(await groupHasKey()).toBe(true);
  });

  it("still takes the redirect of a signed-in tab, which is the browser path", async () => {
    // The popup of the session that opened it was never broken and must not become so —
    // the cookie is simply not consulted here.
    const flowId = await startFlow();
    const browser = await owner.get(callback(flowId, "auth-code-2"));
    expect(browser.status).toBe(200);
    expect(await browser.text()).toContain("Back to PenguinHarness");
    expect(await poll(flowId)).toEqual({
      status: "done",
      provider: "tokendance",
      applied: TOKENDANCE_MODELS,
      defaultOffer: DEFAULT_OFFER,
    });
    expect(exchange.calls).toHaveLength(1);
    expect(await groupHasKey()).toBe(true);
  });

  it("lets another signed-in user deposit no more than a stranger, and land nothing", async () => {
    const flowId = await startFlow();
    // Their cookie is not consulted on this route, so their redirect is received like anyone's.
    expect((await stranger.get(callback(flowId))).status).toBe(200);
    // And that is the end of what it buys them: they cannot poll the flow, so they cannot
    // make the code they deposited become a key in someone else's Project.
    expect((await stranger.get(`${base()}/${flowId}`)).status).toBe(403);
    expect(exchange.calls).toHaveLength(0);
    expect(await groupHasKey()).toBe(false);
    // Only the owner's poll spends it.
    expect((await poll(flowId)).status).toBe("done");
    expect(await groupHasKey()).toBe(true);
  });

  it("buys nothing for a flow id that does not exist", async () => {
    const res = await noSession(callback("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"));
    expect(res.status).toBe(400);
    // The same page an expired or foreign flow gets: a flow id is not a probe for what exists.
    expect(await res.text()).toContain("It took too long or was closed.");
    expect(exchange.calls).toHaveLength(0);
    expect(await groupHasKey()).toBe(false);
  });

  it("cannot be redirected at a Project the flow does not belong to", async () => {
    const flowId = await startFlow();
    const res = await noSession(callback(flowId, "auth-code-1", otherProjectId));
    expect(res.status).toBe(400);
    expect(exchange.calls).toHaveLength(0);
    expect(await groupHasKey(otherProjectId)).toBe(false);
    // And the flow itself is untouched — the misdirected attempt did not spend it.
    expect((await noSession(callback(flowId))).status).toBe(200);
    expect((await poll(flowId)).status).toBe("done");
    expect(await groupHasKey()).toBe(true);
  });

  it("refuses a flow past its ten-minute TTL", async () => {
    const flowId = await startFlow();
    // The service reads the clock through `Date.now()` at call time, so moving it is enough.
    const expired = Date.now() + FLOW_TTL_MS + 1;
    vi.spyOn(Date, "now").mockReturnValue(expired);
    const res = await noSession(callback(flowId));
    expect(res.status).toBe(400);
    expect(exchange.calls).toHaveLength(0);
    vi.restoreAllMocks();
    expect(await groupHasKey()).toBe(false);
  });

  it("bounds a deposited code by the same TTL: an unpolled flow expires with it", async () => {
    const flowId = await startFlow();
    expect((await noSession(callback(flowId))).status).toBe(200);
    // The dialog was closed before its next tick; the code must not outlive the flow.
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + FLOW_TTL_MS + 1);
    expect((await owner.get(`${base()}/${flowId}`)).status).toBe(404);
    vi.restoreAllMocks();
    expect(exchange.calls).toHaveLength(0);
    expect(await groupHasKey()).toBe(false);
  });

  it("is single use: the redirect cannot be replayed, before or after the exchange", async () => {
    const flowId = await startFlow();
    expect((await noSession(callback(flowId))).status).toBe(200);
    // A second redirect must not overwrite the deposited code nor re-arm the exchange.
    const replay = await noSession(callback(flowId, "auth-code-2"));
    expect(replay.status).toBe(400);
    expect(await replay.text()).toContain("This link was used already.");

    expect((await poll(flowId)).status).toBe("done");
    expect((await noSession(callback(flowId))).status).toBe(400);
    // One code redeemed, one verifier spent — and it was the first code, not the replay's.
    expect(exchange.calls).toHaveLength(1);
  });

  it("deposits once when two redirects arrive together, and spends it once", async () => {
    const flowId = await startFlow();
    const both = await Promise.all([
      noSession(callback(flowId, "race-a")),
      noSession(callback(flowId, "race-b")),
    ]);
    // The deposit slot is claimed synchronously, so exactly one of them can take it.
    expect(both.map((r) => r.status).sort()).toEqual([200, 400]);
    expect((await poll(flowId)).status).toBe("done");
    expect(exchange.calls).toHaveLength(1);
  });

  it("redeems a deposited code once when two polls arrive together", async () => {
    // The single-use property lives in the exchange claim now: the verifier and the code are
    // both nulled before the first await, so overlapping polls cannot both mint a key.
    const flowId = await startFlow();
    expect((await noSession(callback(flowId))).status).toBe(200);
    const both = await Promise.all([poll(flowId), poll(flowId)]);
    expect(exchange.calls).toHaveLength(1);
    expect(both.map((r) => r.status)).toContain("done");
    for (const r of both) expect(r.status).not.toBe("error");
    expect(await groupHasKey()).toBe(true);
  });

  it("refuses the HEAD that Hono re-dispatches as a GET, leaving the flow unspent", async () => {
    const flowId = await startFlow();
    const head = await noSession(callback(flowId), { method: "HEAD" });
    expect(head.status).toBe(405);
    expect(await head.text()).toBe("");
    // A method HTTP requires to be safe changed nothing, so the real redirect still lands.
    expect((await noSession(callback(flowId))).status).toBe(200);
    expect((await poll(flowId)).status).toBe("done");
    expect(exchange.calls).toHaveLength(1);
    expect(await groupHasKey()).toBe(true);
  });

  it("has no redirect to receive for a flow that chose manual mode", async () => {
    const started = (await (
      await owner.post(`${base()}/start`, { provider: "tokendance", mode: "manual" })
    ).json()) as ModelOAuthStartResponse;
    // The deployment opted out: no callback URL was ever handed to the provider.
    expect(new URL(started.authorizeUrl).searchParams.has("callback_url")).toBe(false);

    const res = await noSession(callback(started.flowId));
    expect(res.status).toBe(400);
    expect(await res.text()).toContain("It took too long or was closed.");
    expect(exchange.calls).toHaveLength(0);
    expect(await groupHasKey()).toBe(false);

    // The paste box that mode did opt into still redeems it.
    expect((await owner.post(`${base()}/${started.flowId}/code`, { code: "pasted" })).status).toBe(
      200,
    );
    expect(exchange.calls).toHaveLength(1);
    expect(await groupHasKey()).toBe(true);
  });

  it("exempts exactly this literal path, and nothing around it", async () => {
    const flowId = await startFlow();
    // GET on the literal path is the exemption — and it beats the `:flowId` status route,
    // which would otherwise match "callback" and answer JSON from behind the gate.
    const literal = await noSession(`${base()}/callback`);
    expect(literal.status).toBe(400);
    expect(literal.headers.get("content-type")).toContain("text/html");
    // Everything adjacent is still gated: a longer path, another method, the sibling routes.
    expect((await noSession(`${base()}/callback/extra`)).status).toBe(401);
    expect((await noSession(`${base()}/callback`, { method: "POST" })).status).toBe(401);
    expect((await noSession(`${base()}/start`, { method: "POST" })).status).toBe(401);
    expect((await noSession(`${base()}/${flowId}`)).status).toBe(401);
    expect((await noSession(`${base()}/${flowId}/code`, { method: "POST" })).status).toBe(401);
    expect(exchange.calls).toHaveLength(0);
  });
});
