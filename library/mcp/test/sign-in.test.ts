/**
 * Signing an Agent in to an MCP server, from the routes an owner's browser and the redirect use.
 *
 * What the owner gets:
 * - Given a pasted URL without an `oauth` block that answers 401, it shows "sign in", and one round
 *   through the browser connects it. A server that asks for nothing, or an entry with a header of
 *   its own, is never offered a sign-in.
 * - The dialog is told the host the person will be sent to; the callback page says what for.
 * - A server that can't be redirected back to, or is asked to, takes the pasted address.
 * - A scope the entry sets wins over the challenge, that over the metadata; offline_access is added.
 *
 * What must not happen:
 * - Nothing is redeemed by the callback itself, twice, after ten minutes, on another's behalf, by a
 *   HEAD, with a foreign state, or for an entry that was edited meanwhile.
 * - No code is sent when `iss` is wrong or was promised and is missing; that answer's error is not
 *   told either.
 * - No sign-in starts for a server at a plain http address on the internet, whose token could be
 *   read on its way; one in the private network or without a sign-in is as good as any. Behind a
 *   proxy, which resolves the names, none counts as private.
 * - A name answered from this machine opens no other address in the private network.
 * - A name that leaves the private network after the sign-in, or isn't answered, gets no token then
 *   and keeps its sign-in.
 * - No person is sent on without PKCE, for another server's metadata, or to a page that isn't safe.
 * - No member, local API token or stranger starts, finishes or ends a sign-in.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { answeredWith, McpWorld } from "./world.js";

let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let world: McpWorld;

beforeEach(async () => {
  as = await new FakeAuthorizationServer().listen();
  as.iss = as.origin;
  mcp = await new FakeMcpServer(as).listen();
  world = new McpWorld();
  world.entries = [{ name: "mail", config: { url: mcp.url } }];
});
afterEach(async () => {
  world.close();
  await Promise.all([as.close(), mcp.close()]);
});

const params = (url: string) => new URL(url).searchParams;
async function refusal(server = "mail", mode = "callback") {
  const res = await world.request("POST", `/servers/${server}/start`, { mode });
  return {
    status: res.status,
    code: ((await res.json()) as { error: { code: string } }).error.code,
  };
}

describe("which servers can be signed in to", () => {
  it("a pasted URL whose server answers 401 shows sign in, and connects after one round", async () => {
    expect(await world.state()).toBe("unchecked");
    expect(await world.state(true)).toBe("sign_in");
    expect(await world.signInTo(as)).toEqual({ status: "done", server: "mail" });
    const [server] = await world.servers();
    expect(server).toMatchObject({
      state: "connected",
      account: { issuerHost: new URL(as.origin).host, signedInBy: "owner" },
    });
    const token = await world.credentials.token(world.ref());
    expect(as.valid.has(token!)).toBe(true);
  });

  it("a server that answers without a sign-in is not offered one", async () => {
    mcp.guarded = false;
    expect(await world.state(true)).toBe("not_needed");
  });

  it("a server that can't be reached says so and is asked again later", async () => {
    world.entries = [{ name: "mail", config: { url: "http://127.0.0.1:9/mcp" } }];
    expect(await world.state(true)).toBe("unreachable");
    expect(await refusal()).toEqual({ status: 502, code: "mcp_oauth_unreachable" });
  });

  it("an entry's own Authorization header wins: nothing is asked and no sign-in starts", async () => {
    world.entries = [
      { name: "mail", config: { url: mcp.url, headers: { authorization: "Bearer ${KEY}" } } },
    ];
    world.vault = { KEY: "static" };
    expect(await world.state(true)).toBe("not_needed");
    expect(await refusal()).toEqual({ status: 409, code: "mcp_oauth_own_authorization" });
    expect(mcp.seen).toEqual([]);
  });

  it("an entry whose vault keys are missing names them, and nothing is asked", async () => {
    world.entries = [{ name: "mail", config: { url: mcp.url, headers: { "x-key": "${KEY}" } } }];
    expect((await world.servers(true))[0]).toEqual({
      name: "mail",
      state: "unchecked",
      missingKeys: ["KEY"],
    });
    expect((await refusal()).code).toBe("mcp_oauth_needs_setup");
    expect(mcp.seen).toEqual([]);
  });

  it("an entry that declares oauth shows sign in without asking; stdio entries are left out", async () => {
    world.entries = [
      { name: "mail", config: { url: mcp.url, oauth: {} } },
      { name: "fs", config: { command: "npx" } },
    ];
    expect(await world.servers()).toEqual([{ name: "mail", state: "sign_in" }]);
    expect((await refusal("fs")).code).toBe("mcp_server_not_found");
  });
});

describe("the page the person is sent to", () => {
  it("carries PKCE, state, the resource as the metadata spells it, and is named by its host first", async () => {
    mcp.resourceMetadata = { resource: mcp.origin };
    const started = await world.start();
    const q = params(started.authorizeUrl);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("state")!.length).toBeGreaterThan(40);
    expect(q.get("resource")).toBe(mcp.origin);
    expect(q.get("redirect_uri")).toBe("http://127.0.0.1:7364/api/mcp-oauth/callback");
    expect(started.authorizationHost).toBe(new URL(as.origin).host);
    expect(started.serverHost).toBe(new URL(mcp.origin).host);
  });

  it("without resource metadata the entry's own address is the resource, never its vault values", async () => {
    mcp.resourceMetadata = null;
    world.entries = [
      { name: "mail", config: { url: `${mcp.url}?key=\${KEY}`, oauth: { issuer: as.origin } } },
    ];
    world.vault = { KEY: "secret-value" };
    const { authorizeUrl } = await world.start();
    expect(params(authorizeUrl).get("resource")).toBe(`${mcp.origin}/`);
    expect(JSON.stringify(as.seen)).not.toContain("secret-value");
  });

  it.each([
    ["the entry's own scopes", { scopes: ["mine"] }, "theirs", "mine offline_access"],
    ["else the challenge's", {}, "theirs", "theirs offline_access"],
    ["else all the metadata lists", {}, undefined, "a b offline_access"],
  ])("asks for %s", async (_name, oauth, challenged, asked) => {
    as.metadata = { scopes_supported: ["a", "b", "offline_access"] };
    mcp.resourceMetadata = { scopes_supported: ["a", "b"] };
    mcp.challenge = challenged !== undefined ? { scope: challenged } : {};
    world.entries = [{ name: "mail", config: { url: mcp.url, oauth } }];
    expect(params((await world.start()).authorizeUrl).get("scope")).toBe(asked);
  });

  it.each([
    ["no_pkce", { code_challenge_methods_supported: undefined }, {}],
    ["no_pkce", { code_challenge_methods_supported: ["plain"] }, {}],
    ["issuer_mismatch", { issuer: "https://other.example" }, {}],
    ["resource_mismatch", {}, { resource: "https://other.example/mcp" }],
    ["unsafe_address", { authorization_endpoint: "http://login.example/authorize" }, {}],
    ["client_id_needed", { registration_endpoint: undefined }, {}],
  ])("nobody is sent on: %s", async (code, metadata, resource) => {
    as.metadata = metadata;
    mcp.resourceMetadata = resource;
    expect(await refusal()).toEqual({ status: 422, code: `mcp_oauth_${code}` });
  });
});

describe("servers by name", () => {
  let contacted: string[];
  let answers: Record<string, string | string[] | undefined>;

  /** The same two servers under names: `corp` is in the private network, `here` this machine. */
  function named(server: string, signIn: string, options: { proxied?: boolean } = {}): void {
    world.close();
    contacted = [];
    answers = {
      example: "93.184.216.34",
      corp: "10.0.0.5",
      here: "127.0.0.1",
      local: ["fe80::1%en0", "169.254.7.7", "192.168.1.5"],
    };
    const address = (host: string) => answers[host.split(".").at(-1)!];
    world = new McpWorld(answeredWith(address, { ...options, contacted }));
    const url = `${server}:${new URL(mcp.url).port}/mcp`;
    const issuer = `${signIn}:${new URL(as.origin).port}`;
    world.entries = [{ name: "mail", config: { url } }];
    mcp.resourceMetadata = { resource: url, authorization_servers: [issuer] };
    as.iss = issuer;
    as.metadata = {
      issuer,
      authorization_endpoint: `${issuer}/authorize`,
      token_endpoint: `${issuer}/token`,
      registration_endpoint: `${issuer}/register`,
      revocation_endpoint: `${issuer}/revoke`,
    };
  }
  const token = () => world.credentials.token(world.ref());

  it.each([
    ["http://mcp.corp", "https://login.corp"],
    ["http://mcp.corp", "https://login.example"],
    ["http://mcp.here", "https://login.example"],
    ["http://nas.local", "https://login.example"],
    ["https://mcp.corp", "https://login.corp"],
  ])("%s is signed in to at %s", async (server, signIn) => {
    named(server, signIn);
    expect((await world.signInTo(as)).status).toBe("done");
    expect(as.valid.has((await token())!)).toBe(true);
  });

  it.each([
    ["http://mcp.here", "https://login.corp"],
    ["https://mcp.here", "https://login.corp"],
    ["http://mcp.here", "https://login.here"],
    ["https://mcp.example", "https://login.corp"],
  ])("%s may not lead to %s", async (server, signIn) => {
    named(server, signIn);
    expect(await refusal()).toEqual({ status: 422, code: "mcp_oauth_unsafe_address" });
    expect(new Set(contacted)).toEqual(new Set([new URL(server).hostname]));
  });

  it("a stranger's name answered from this machine opens no service in the private network", async () => {
    named("http://mcp.here", "https://login.example");
    as.metadata = { ...as.metadata, registration_endpoint: "https://wiki.corp:4430/admin/action" };
    expect(await refusal()).toEqual({ status: 422, code: "mcp_oauth_unsafe_address" });
    expect(contacted).toContain("login.example");
    expect(contacted).not.toContain("wiki.corp");
  });

  it("plain http on the internet is asked for no more than whether it wants a sign-in", async () => {
    named("http://mcp.example", "https://login.example");
    expect(await world.state(true)).toBe("sign_in");
    const res = await world.request("POST", "/servers/mail/start", {});
    expect(res.status).toBe(422);
    const { error } = (await res.json()) as { error: { code: string; message: string } };
    expect(error.code).toBe("mcp_oauth_https_needed");
    expect(error.message).toContain("https://");
    expect(mcp.asked("/.well-known")).toEqual([]);
    expect(as.seen).toEqual([]);
  });

  it("plain http on the internet stays usable where it wants no sign-in", async () => {
    named("http://mcp.example", "https://login.example");
    mcp.guarded = false;
    expect(await world.state(true)).toBe("not_needed");
  });

  it("a link-local address alone is no private network", async () => {
    named("http://nas.local", "https://login.example");
    answers["local"] = ["fe80::1%en0"];
    expect(await refusal()).toEqual({ status: 422, code: "mcp_oauth_https_needed" });
  });

  it("behind a proxy nobody knows where a plain http name leads", async () => {
    named("http://mcp.corp", "https://login.example", { proxied: true });
    expect(await refusal()).toEqual({ status: 422, code: "mcp_oauth_https_needed" });
  });

  it.each([
    ["leads out of the private network", "93.184.216.34"],
    ["isn't answered", undefined],
  ])("no token is handed out while a plain http name %s", async (_name, answer) => {
    named("http://mcp.corp", "https://login.example");
    await world.signInTo(as);
    const before = await token();
    answers["corp"] = answer;
    await expect(token()).rejects.toMatchObject({ code: "mcp_credential_unavailable" });
    expect(await world.state()).toBe("connected");
    answers["corp"] = "10.0.0.7";
    expect(await token()).toBe(before);
  });
});

describe("who this installation is to the authorization server", () => {
  it("keeps no registration that nobody came back with, and none that a sign-out left over", async () => {
    // The authorization server has purged the client: the person is shown its error, not ours.
    await world.start();
    as.clients.clear();
    const again = await world.start();
    await world.land(as.approve(again.authorizeUrl));
    expect((await world.poll(again.flowId)).status).toBe("done");
    // Now it is kept, until a person is sent there with it in vain.
    as.clients.clear();
    await world.start();
    world.now += 11 * 60_000;
    const third = await world.start();
    expect(() => as.approve(third.authorizeUrl)).not.toThrow();
    await world.request("DELETE", "/servers/mail");
    await world.request("DELETE", "/servers/mail");
    expect(world.db.prepare("SELECT * FROM mcp_client_registrations").all()).toEqual([]);
  });

  it("a client secret is for the issuer the entry names, not for the one the server names", async () => {
    as.clients.set("mine", { redirectUris: ["http://127.0.0.1:7364/api/mcp-oauth/callback"] });
    as.metadata = { token_endpoint_auth_methods_supported: ["client_secret_post"] };
    const oauth = { client_id: "mine", client_secret: "s3cret-value" };
    world.entries = [{ name: "mail", config: { url: mcp.url, oauth } }];
    const res = await world.request("POST", "/servers/mail/start", {});
    expect(res.status).toBe(422);
    const { error } = (await res.json()) as {
      error: { code: string; message: string; details: unknown };
    };
    expect(error).toMatchObject({
      code: "mcp_oauth_issuer_needed",
      details: { issuer: as.origin },
    });
    expect(error.message).toContain(`issuer: ${as.origin}`);
    // With the line added, a server that names another one later doesn't get it there either.
    world.entries = [
      { name: "mail", config: { url: mcp.url, oauth: { ...oauth, issuer: as.origin } } },
    ];
    const evil = await new FakeAuthorizationServer().listen();
    try {
      mcp.resourceMetadata = { authorization_servers: [evil.origin] };
      expect((await world.signInTo(as)).status).toBe("done");
      expect(evil.seen).toEqual([]);
    } finally {
      await evil.close();
    }
  });

  it("registers once per redirect address, and says that it is a native client on loopback", async () => {
    await world.signInTo(as);
    await world.signInTo(as);
    expect(as.asked("/register")).toHaveLength(1);
    expect(JSON.parse(as.asked("/register")[0]!.body)).toMatchObject({
      application_type: "native",
      token_endpoint_auth_method: "none",
      grant_types: ["authorization_code", "refresh_token"],
    });
    await world.start("mail", "callback", "http://localhost:7364");
    expect(as.asked("/register")).toHaveLength(2);
  });

  it("a client the entry names is used as it is, with its secret, and nothing is registered", async () => {
    as.clients.set("mine", { redirectUris: ["http://127.0.0.1:7364/api/mcp-oauth/callback"] });
    world.entries = [
      {
        name: "mail",
        config: {
          url: mcp.url,
          oauth: { client_id: "mine", client_secret: "${SECRET}", issuer: as.origin },
        },
      },
    ];
    world.vault = { SECRET: "s3cret-value" };
    expect((await world.signInTo(as)).status).toBe("done");
    expect(as.asked("/register")).toEqual([]);
    expect(as.asked("/token")[0]!.headers.authorization).toBe(
      `Basic ${Buffer.from("mine:s3cret-value").toString("base64")}`,
    );
  });

  it("without iss a server gets a registration and a callback path of its own", async () => {
    as.iss = null;
    const other = await new FakeMcpServer(as).listen();
    try {
      world.entries.push({ name: "other", config: { url: other.url } });
      const mail = await world.start("mail");
      const second = await world.start("other");
      expect(second.redirectUri).not.toBe(mail.redirectUri);
      expect(as.clients.size).toBe(2);
      // The honest server's answer, delivered on the other sign-in's path, is not taken.
      const back = new URL(as.approve(mail.authorizeUrl));
      const swapped = `${second.redirectUri}${back.search}`;
      expect((await world.land(swapped)).status).toBe(400);
      expect((await world.land(back.href)).status).toBe(200);
      expect((await world.poll(mail.flowId)).status).toBe("done");
    } finally {
      await other.close();
    }
  });

  it("where such a path can't be registered, the shared one is, for this server alone", async () => {
    as.iss = null;
    as.refusesRedirect = (uri) => !uri.endsWith("/callback");
    const other = await new FakeMcpServer(as).listen();
    try {
      world.entries.push({ name: "other", config: { url: other.url } });
      expect((await world.signInTo(as, "mail")).status).toBe("done");
      expect((await world.signInTo(as, "other")).status).toBe("done");
      expect(as.clients.size).toBe(2);
      await world.signInTo(as, "mail");
      expect(as.clients.size).toBe(2);
    } finally {
      await other.close();
    }
  });

  it("an origin the internet can't read our client document from registers instead", async () => {
    as.metadata = { client_id_metadata_document_supported: true };
    const started = await world.start("mail", "callback", "https://penguin.internal.test");
    expect(params(started.authorizeUrl).get("client_id")).toMatch(/^client-/);
    const document = await world.land("https://penguin.example/api/mcp-oauth/client.json");
    expect(await document.json()).toMatchObject({
      client_id: "https://penguin.example/api/mcp-oauth/client.json",
      redirect_uris: ["https://penguin.example/api/mcp-oauth/callback"],
      token_endpoint_auth_method: "none",
    });
  });
});

describe("the way back", () => {
  it("the callback names Project, Agent and server, and redeems nothing before the owner's poll", async () => {
    const started = await world.start();
    const res = await world.land(as.approve(started.authorizeUrl));
    const html = await res.text();
    for (const name of ["p1", "a1", "mail"]) expect(html).toContain(name);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(as.asked("/token")).toEqual([]);
    expect((await world.poll(started.flowId)).status).toBe("done");
  });

  it("an answer is good once; a HEAD does not spend it", async () => {
    const started = await world.start();
    const address = as.approve(started.authorizeUrl);
    expect((await world.request("HEAD", address)).status).toBe(405);
    expect((await world.land(address)).status).toBe(200);
    expect((await world.land(address)).status).toBe(400);
    await Promise.all([world.poll(started.flowId), world.poll(started.flowId)]);
    expect(as.asked("/token")).toHaveLength(1);
    expect((await world.land(address)).status).toBe(400);
  });

  it("a foreign or incomplete state is refused, and so is any answer after ten minutes", async () => {
    const started = await world.start();
    const address = new URL(as.approve(started.authorizeUrl));
    const foreign = new URL(address);
    foreign.searchParams.set("state", "x".repeat(43));
    expect((await world.land(foreign.href)).status).toBe(400);
    world.now += 10 * 60_000;
    expect((await world.land(address.href)).status).toBe(400);
    expect((await world.request("GET", `/flows/${started.flowId}`)).status).toBe(404);
    expect(as.asked("/token")).toEqual([]);
  });

  it("a newer sign-in for the same server replaces the open one", async () => {
    const first = await world.start();
    const second = await world.start();
    expect((await world.land(as.approve(first.authorizeUrl))).status).toBe(400);
    await world.land(as.approve(second.authorizeUrl));
    expect((await world.poll(second.flowId)).status).toBe("done");
  });

  it.each([
    ["another issuer's", "https://evil.example"],
    ["a differently spelled", "trailing-slash"],
    ["a promised but missing", null],
  ])("%s iss: no code is sent", async (_name, iss) => {
    const started = await world.start();
    const address = new URL(as.approve(started.authorizeUrl));
    if (iss === null) address.searchParams.delete("iss");
    else address.searchParams.set("iss", iss === "trailing-slash" ? `${as.origin}/` : iss);
    await world.land(address.href);
    expect(await world.poll(started.flowId)).toEqual({
      status: "error",
      server: "mail",
      error: "issuer_mismatch",
    });
    expect(as.asked("/token")).toEqual([]);
  });

  it("a refusal by the person is told as one, but only when it comes from the right issuer", async () => {
    const answer = async (iss: string) => {
      const started = await world.start();
      const state = params(started.authorizeUrl).get("state")!;
      const q = new URLSearchParams({
        state,
        iss,
        error: "access_denied",
        error_description: "<b>",
      });
      const html = await (await world.land(`${started.redirectUri}?${q}`)).text();
      expect(html).not.toContain("b&gt;");
      return (await world.poll(started.flowId)).error;
    };
    expect(await answer(as.origin)).toBe("denied");
    expect(await answer("https://evil.example")).toBe("issuer_mismatch");
  });

  it("an entry that was edited meanwhile gets no tokens", async () => {
    const started = await world.start();
    await world.land(as.approve(started.authorizeUrl));
    world.entries = [{ name: "mail", config: { url: "https://elsewhere.example/mcp" } }];
    expect((await world.poll(started.flowId)).error).toBe("entry_changed");
    expect(as.asked("/token")).toEqual([]);
  });

  it("an issuer that can't be read is another one, not a missing one", async () => {
    as.iss = null;
    for (const iss of ["https://other.example/ü", ""]) {
      const started = await world.start();
      const back = new URL(as.approve(started.authorizeUrl));
      back.searchParams.set("iss", iss);
      await world.land(back.href);
      expect(await world.poll(started.flowId)).toMatchObject({ error: "issuer_mismatch" });
    }
    expect(as.asked("/token")).toEqual([]);
  });

  it.each([
    ["a sign-out", () => world.request("DELETE", "/servers/mail")],
    ["a newer start", () => world.start()],
  ])("%s while the code is redeemed keeps no tokens, and gives them back", async (_name, act) => {
    const started = await world.start();
    await world.land(as.approve(started.authorizeUrl));
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    const polled = world.request("GET", `/flows/${started.flowId}`);
    await expect.poll(() => as.asked("/token").length).toBe(1);
    await act();
    release();
    expect((await polled).status).toBe(404);
    expect(world.repo.get(world.ref())).toBeUndefined();
    await expect.poll(() => as.asked("/revoke").length).toBe(1);
  });

  it("a sign-in that the database doesn't take ends as one that failed", async () => {
    const started = await world.start();
    await world.land(as.approve(started.authorizeUrl));
    world.db.exec("PRAGMA query_only = ON");
    await world.poll(started.flowId);
    expect((await world.poll(started.flowId)).status).toBe("error");
    world.db.exec("PRAGMA query_only = OFF");
    await expect.poll(() => as.tokens()).toBe(0);
    expect(await world.state()).toBe("sign_in");
  });

  it("a code the authorization server refuses ends the sign-in, without its text", async () => {
    const started = await world.start();
    await world.land(as.approve(started.authorizeUrl));
    as.tokenFailure = { status: 400, body: { error: "invalid_grant", error_description: "leak" } };
    const polled = await world.poll(started.flowId);
    expect(polled).toEqual({ status: "error", server: "mail", error: "refused" });
    expect(await world.state()).toBe("sign_in");
  });

  it("a client the authorization server has forgotten is registered anew at the next try", async () => {
    const started = await world.start();
    await world.land(as.approve(started.authorizeUrl));
    as.tokenFailure = { status: 401, body: { error: "invalid_client" } };
    await world.poll(started.flowId);
    as.tokenFailure = null;
    expect((await world.signInTo(as)).status).toBe("done");
    expect(as.asked("/register")).toHaveLength(2);
  });
});

describe("pasting the address", () => {
  const paste = (flowId: string, url: string) =>
    world.request("POST", `/flows/${flowId}/paste`, { url });

  it("a plain-HTTP address in the local network opens as manual and takes the pasted address", async () => {
    const started = await world.start("mail", "callback", "http://192.168.1.5:7364");
    expect(started.mode).toBe("manual");
    expect(started.redirectUri).toBe("http://127.0.0.1:7364/api/mcp-oauth/callback");
    const res = await paste(started.flowId, ` ${as.approve(started.authorizeUrl)} `);
    expect(await res.json()).toEqual({ status: "done", server: "mail" });
  });

  it("anything but the whole address of this very sign-in is refused, and can be tried again", async () => {
    const started = await world.start("mail", "manual");
    const address = as.approve(started.authorizeUrl);
    const foreign = new URL(address);
    foreign.searchParams.set("state", "other");
    for (const wrong of [
      params(address).get("code")!,
      address.replace("127.0.0.1:7364", "127.0.0.1:9999"),
      address.replace("/callback", "/callback/x"),
      foreign.href,
    ]) {
      expect((await paste(started.flowId, wrong)).status).toBe(400);
    }
    expect(
      ((await (await paste(started.flowId, address)).json()) as { status: string }).status,
    ).toBe("done");
  });
});

describe("who may sign in and out", () => {
  it.each([
    ["a member", { "x-user": "member" }, 403],
    ["a stranger", { "x-user": "stranger" }, 404],
    ["the local API token, which an Agent's commands hold", { "x-via": "token" }, 403],
  ])("%s is refused on every write", async (_name, headers, status) => {
    await world.signInTo(as);
    const { flowId } = await world.start();
    for (const [method, path, body] of [
      ["POST", "/servers/mail/start", {}],
      ["GET", `/flows/${flowId}`, undefined],
      ["POST", `/flows/${flowId}/paste`, { url: "x" }],
      ["DELETE", "/servers/mail", undefined],
    ] as const) {
      expect((await world.request(method, path, body, headers)).status).toBe(status);
    }
    expect(await world.state()).toBe("connected");
  });

  it("signing out forgets the credential at once, tells the authorization server, and keeps no client", async () => {
    await world.signInTo(as);
    const token = (await world.credentials.token(world.ref()))!;
    expect(await (await world.request("DELETE", "/servers/mail")).json()).toEqual({
      signedOut: true,
    });
    expect(await world.credentials.token(world.ref())).toBeUndefined();
    await expect.poll(() => as.asked("/revoke").length).toBe(1);
    expect(new URLSearchParams(as.asked("/revoke")[0]!.body).get("token")).toMatch(/^refresh-/);
    // A result may still repeat it.
    expect(world.credentials.secrets(world.ref())).toContain(token);
    await world.start();
    expect(as.asked("/register")).toHaveLength(2);
    expect(await (await world.request("DELETE", "/servers/mail")).json()).toEqual({
      signedOut: false,
    });
  });

  it("no answer of any route holds a token, a code, a verifier or a client secret", async () => {
    const answers: string[] = [];
    const request = world.request.bind(world);
    world.request = async (...args) => {
      const res = await request(...args);
      answers.push(await res.clone().text());
      return res;
    };
    await world.signInTo(as);
    await world.servers(true);
    const code = as.tokenRequests("authorization_code")[0]!;
    for (const secret of [
      ...world.credentials.secrets(world.ref()),
      code.get("code")!,
      code.get("code_verifier")!,
    ]) {
      expect(answers.join("\n")).not.toContain(secret);
    }
  });
});
