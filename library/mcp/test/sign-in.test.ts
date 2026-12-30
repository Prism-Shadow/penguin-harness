/**
 * Signing an Agent in to an MCP server, from the routes an owner's browser and the redirect use.
 *
 * What the owner gets:
 * - A server that answers 401, or an entry with an `oauth` block, shows "sign in", and one round
 *   through the browser signs in. A server that asks for nothing, is away, or has a header of its
 *   own isn't listed.
 * - The dialog is told the host the person will be sent to; the callback page says what for.
 * - Where the browser can't come back, the pasted address finishes it.
 * - A scope the entry sets wins over the challenge, that over the metadata; offline_access is added.
 * - A 403 for a scope is offered as "more access", and the next sign-in asks for both.
 *
 * What must not happen:
 * - Nothing is redeemed by the callback itself, twice, after ten minutes, by a HEAD, with a
 *   foreign state, or by a newer sign-in's older flow.
 * - No code is sent when `iss` is wrong, unreadable, or was promised and is missing; that answer's
 *   error isn't told either.
 * - A sign-out, a newer start or an edit while the code is redeemed keeps no tokens.
 * - Nobody is sent on without PKCE, for another server's metadata, to a page that isn't safe, or
 *   for a server at a plain http address on the internet.
 * - A client secret goes to the issuer the entry names, never to one that the server names.
 * - No member, stranger or local API token starts, finishes or ends a sign-in.
 * - No answer holds a token, a code, a verifier or a client secret.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CreateTable } from "@prismshadow/penguin-library-db";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { McpWorld, ORIGIN } from "./world.js";

let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let world: McpWorld;

beforeEach(async () => {
  as = await new FakeAuthorizationServer().listen();
  as.iss = as.origin;
  mcp = await new FakeMcpServer(as).listen();
  world = new McpWorld();
  use({});
});
afterEach(async () => {
  world.close();
  await Promise.all([as.close(), mcp.close()]);
});

const params = (url: string) => new URL(url).searchParams;
const use = (config: Record<string, unknown>) => {
  world.entries = [{ name: "mail", config: { url: mcp.url, ...config } }];
};
const land = async (address: string | URL) => (await world.request("GET", String(address))).status;

describe("which servers are listed", () => {
  it("one that answers 401 asks for a sign-in, and one round through the browser gives it", async () => {
    expect(await world.servers()).toEqual([{ name: "mail", signedIn: false }]);
    expect(await world.signInTo(as)).toEqual({ status: "done" });
    expect(await world.servers()).toMatchObject([
      {
        signedIn: true,
        account: { issuerHost: new URL(as.origin).host, signedInBy: "owner" },
      },
    ]);
    expect(as.valid.has((await world.token())!)).toBe(true);
  });

  it("one can be signed in to on a database that this feature's first version made", async () => {
    world.close();
    const first = `CREATE TABLE IF NOT EXISTS mcp_credentials (
      project_id TEXT NOT NULL, agent_id TEXT NOT NULL, server_name TEXT NOT NULL,
      server_url TEXT NOT NULL, server_reach TEXT NOT NULL, issuer TEXT NOT NULL,
      PRIMARY KEY (project_id, agent_id, server_name)
    );`;
    world = new McpWorld([new CreateTable(first)]);
    use({});
    expect(await world.signInTo(as)).toEqual({ status: "done" });
  });

  it("one that asks for nothing, is away, has its own header or lacks a vault key isn't", async () => {
    world.vault = { KEY: "static" };
    world.entries = [
      { name: "own", config: { url: mcp.url, headers: { authorization: "Bearer ${KEY}" } } },
      { name: "waiting", config: { url: mcp.url, headers: { "x-key": "${MISSING}" } } },
      { name: "away", config: { url: "http://127.0.0.1:9/mcp" } },
      { name: "fs", config: { command: "npx" } },
      { name: "declared", config: { url: mcp.url, oauth: {} } },
    ];
    expect(await world.servers()).toEqual([{ name: "declared", signedIn: false }]);
    expect(mcp.seen).toEqual([]);
    for (const name of ["own", "waiting", "fs"]) {
      expect((await world.refusal(name)).code).toBe("mcp_server_not_found");
    }
    expect((await world.refusal("away")).code).toBe("mcp_oauth_unreachable");
    mcp.guarded = false;
    use({});
    expect(await world.servers()).toEqual([]);
  });
});

describe("the page the person is sent to", () => {
  it("carries PKCE, state and the resource as the metadata spells it, and its host is named", async () => {
    mcp.resourceMetadata = { resource: mcp.origin };
    const started = await world.start();
    const q = params(started.authorizeUrl);
    expect(q.get("code_challenge_method")).toBe("S256");
    expect(q.get("state")!.length).toBeGreaterThan(40);
    expect(q.get("resource")).toBe(mcp.origin);
    expect(q.get("redirect_uri")).toBe(`${ORIGIN}/api/mcp-oauth/callback`);
    expect(started).toMatchObject({
      authorizationHost: new URL(as.origin).host,
      serverHost: new URL(mcp.origin).host,
      chosenByServer: true,
    });
    use({ oauth: { issuer: as.origin } });
    expect(await world.start()).toMatchObject({ chosenByServer: false });
  });

  it("never holds a vault value of the server's address", async () => {
    mcp.resourceMetadata = null;
    use({ url: `${mcp.url}?key=\${KEY}`, oauth: { issuer: as.origin } });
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
    use({ oauth });
    expect(params((await world.start()).authorizeUrl).get("scope")).toBe(asked);
  });

  it("asks for what a call lacked, beside all that is granted", async () => {
    use({ oauth: { scopes: ["mail.read"] } });
    await world.signInTo(as);
    world.auth().onInsufficientScope("mail.read mail.send");
    expect(await world.servers()).toMatchObject([{ signedIn: true, missingScopes: ["mail.send"] }]);
    expect(params((await world.start()).authorizeUrl).get("scope")).toBe("mail.read mail.send");
    await world.signInTo(as);
    expect((await world.servers())[0]!.missingScopes).toBeUndefined();
  });

  it("isn't asked for ever more scopes by a server that refuses every call", async () => {
    await world.signInTo(as);
    world.auth().onInsufficientScope("mail.send");
    world.auth().onInsufficientScope("x".repeat(5_000));
    for (let i = 0; i < 200; i++) world.auth().onInsufficientScope(`s${i}-${"x".repeat(60)}`);
    const { missingScopes } = (await world.servers())[0]!;
    expect(missingScopes).toContain("mail.send");
    expect(missingScopes!.length).toBeLessThanOrEqual(50);
    expect((await world.start()).authorizeUrl.length).toBeLessThan(6_000);
  });

  it.each([
    ["not_supported", "without PKCE", { code_challenge_methods_supported: undefined }, {}],
    ["not_supported", "with plain PKCE", { code_challenge_methods_supported: ["plain"] }, {}],
    ["not_supported", "for another issuer", { issuer: "https://other.example" }, {}],
    ["not_supported", "for another server", {}, { resource: "https://other.example/mcp" }],
    ["unsafe_address", "over http", { authorization_endpoint: "http://login.example/a" }, {}],
    ["unsafe_address", "to approve in vain", { token_endpoint: "http://192.168.1.5/token" }, {}],
    ["client_id_needed", "unregistered", { registration_endpoint: undefined }, {}],
  ])("%s: nobody is sent on %s", async (code, _name, metadata, resource) => {
    as.metadata = metadata;
    mcp.resourceMetadata = resource;
    expect((await world.refusal()).code).toBe(`mcp_oauth_${code}`);
  });

  it("isn't opened for a server whose token could be read on its way", async () => {
    use({ url: "http://mcp.example/mcp" });
    expect((await world.refusal()).code).toBe("mcp_oauth_https_needed");
  });
});

describe("a client the entry names", () => {
  const oauth = { client_id: "mine", client_secret: "${SECRET}" };
  beforeEach(() => {
    as.clients.set("mine", {
      redirectUris: [`${ORIGIN}/api/mcp-oauth/callback`],
      secret: "s3cret-value",
    });
    world.vault = { SECRET: "s3cret-value" };
  });

  it("isn't registered, and its secret goes to the issuer the entry names, whoever the server names", async () => {
    use({ oauth });
    const refused = await world.refusal();
    expect(refused).toMatchObject({
      code: "mcp_oauth_issuer_needed",
      details: { value: `${as.origin}/` },
    });
    use({ oauth: { ...oauth, issuer: `${as.origin}/` } });
    const evil = await new FakeAuthorizationServer().listen();
    try {
      mcp.resourceMetadata = { authorization_servers: [evil.origin] };
      expect(await world.signInTo(as)).toEqual({ status: "done" });
      expect(evil.seen).toEqual([]);
    } finally {
      await evil.close();
    }
    expect(as.asked("/register")).toEqual([]);
    expect(as.asked("/token")[0]!.headers.authorization).toBe(
      `Basic ${Buffer.from("mine:s3cret-value").toString("base64")}`,
    );
  });
});

describe("the way back", () => {
  it("names Project, Agent and server, and redeems nothing before the owner's poll", async () => {
    const started = await world.start();
    const res = await world.request("GET", as.approve(started.authorizeUrl));
    const html = await res.text();
    for (const name of ["p1", "a1", "mail"]) expect(html).toContain(name);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(as.asked("/token")).toEqual([]);
    expect(await world.poll(started.flowId)).toEqual({ status: "done" });
  });

  it("takes an answer once, and a HEAD does not spend it", async () => {
    const started = await world.start();
    const address = as.approve(started.authorizeUrl);
    expect((await world.request("HEAD", address)).status).toBe(405);
    expect(await land(address)).toBe(200);
    expect(await land(address)).toBe(400);
    await Promise.all([world.poll(started.flowId), world.poll(started.flowId)]);
    expect(as.asked("/token")).toHaveLength(1);
    expect(await land(address)).toBe(400);
  });

  it("refuses a foreign state, an older flow's answer, and any after ten minutes", async () => {
    const older = await world.start();
    const started = await world.start();
    const address = as.approve(started.authorizeUrl);
    const foreign = new URL(address);
    foreign.searchParams.set("state", "x".repeat(43));
    expect(await land(foreign)).toBe(400);
    expect(await land(as.approve(older.authorizeUrl))).toBe(400);
    world.now += 10 * 60_000;
    expect(await land(address)).toBe(400);
    expect((await world.request("GET", `/flows/${started.flowId}`)).status).toBe(404);
    expect(as.asked("/token")).toEqual([]);
  });

  it.each([
    ["another issuer's", "https://evil.example"],
    ["an unreadable", "https://evil.example/ü"],
    ["a promised but missing", null],
  ])("sends no code for %s iss", async (_name, iss) => {
    const started = await world.start();
    const address = new URL(as.approve(started.authorizeUrl));
    if (iss === null) address.searchParams.delete("iss");
    else address.searchParams.set("iss", iss);
    await land(address);
    expect(await world.poll(started.flowId)).toMatchObject({ error: "refused" });
    expect(as.asked("/token")).toEqual([]);
  });

  it("tells a refusal by the person, but only one from the right issuer, and never its text", async () => {
    const answer = async (iss: string) => {
      const started = await world.start();
      const state = params(started.authorizeUrl).get("state")!;
      const said = { state, iss, error: "access_denied", error_description: "leak" };
      await land(`${ORIGIN}/api/mcp-oauth/callback?${new URLSearchParams(said)}`);
      return (await world.poll(started.flowId)).error;
    };
    expect(await answer(as.origin)).toBe("denied");
    expect(await answer("https://evil.example")).toBe("refused");
    as.tokenFailure = { status: 400, body: { error: "invalid_grant", error_description: "leak" } };
    expect(await world.signInTo(as)).toMatchObject({ status: "error", error: "refused" });
    expect(world.answers.join()).not.toContain("leak");
  });

  it.each([
    ["a sign-out", () => world.request("DELETE", "/servers/mail")],
    ["a newer start", () => world.start()],
    ["an edit of the entry", async () => use({ url: "https://elsewhere.example/mcp" })],
    ["another issuer", async () => use({ oauth: { issuer: "https://other.example" } })],
  ])("%s while the code is redeemed keeps no tokens, and gives them back", async (_name, act) => {
    const started = await world.start();
    await land(as.approve(started.authorizeUrl));
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    const polled = world.poll(started.flowId);
    await expect.poll(() => as.asked("/token").length).toBe(1);
    await act();
    release();
    expect(await polled).toMatchObject({ error: "entry_changed" });
    expect(world.row()).toBeUndefined();
    await expect.poll(() => as.tokens()).toBe(0);
  });
});

describe("a failure of our own", () => {
  it.each([
    ["the database's", "ERR_SQLITE_ERROR NOT NULL constraint failed"],
    ["any other", "SyntaxError"],
  ])(
    "%s isn't put on the authorization server, and is logged without a secret",
    async (_name, logged) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
      try {
        const started = await world.start();
        await land(as.approve(started.authorizeUrl));
        if (logged === "SyntaxError") {
          // As a parser does, it quotes the file.
          vi.spyOn(world.repo, "save").mockImplementation(({ accessToken }) => {
            throw new SyntaxError(`Unexpected token in KEY=${accessToken}`);
          });
        } else {
          world.db.exec(
            "CREATE TRIGGER full BEFORE INSERT ON mcp_sign_ins BEGIN SELECT RAISE(ABORT, 'NOT NULL constraint failed'); END",
          );
        }
        expect(await world.poll(started.flowId)).toMatchObject({
          status: "error",
          error: "failed",
        });
        const said = log.mock.calls.join("\n");
        expect(said).toContain(logged);
        expect(said).not.toMatch(/access-|refresh-|KEY=/);
        await expect.poll(() => as.tokens()).toBe(0);
      } finally {
        log.mockRestore();
      }
    },
  );
});

describe("pasting the address", () => {
  it("finishes the sign-in of a page the browser can't be sent back to, with that address alone", async () => {
    const started = await world.start("http://192.168.1.5:7364");
    const paste = (url: string) => world.request("POST", `/flows/${started.flowId}/paste`, { url });
    expect(params(started.authorizeUrl).get("redirect_uri")).toBe(
      `${ORIGIN}/api/mcp-oauth/callback`,
    );
    const address = as.approve(started.authorizeUrl);
    const foreign = new URL(address);
    foreign.searchParams.set("state", "other");
    for (const wrong of [
      params(address).get("code")!,
      address.replace("127.0.0.1:7364", "127.0.0.1:9999"),
      foreign.href,
    ]) {
      expect((await paste(wrong)).status).toBe(400);
    }
    expect(await (await paste(` ${address} `)).json()).toEqual({ status: "done" });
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
    expect(await world.servers()).toMatchObject([{ signedIn: true }]);
  });

  it("signing out forgets the credential at once and tells the authorization server", async () => {
    await world.signInTo(as);
    const signOut = async () => (await world.request("DELETE", "/servers/mail")).json();
    expect(await signOut()).toEqual({ signedOut: true });
    expect(await world.token()).toBeUndefined();
    await expect.poll(() => as.asked("/revoke").length).toBe(1);
    expect(new URLSearchParams(as.asked("/revoke")[0]!.body).get("token")).toMatch(/^refresh-/);
    expect(await signOut()).toEqual({ signedOut: false });
  });

  it("signing in again gives the old tokens back, unless the client is the same", async () => {
    await world.signInTo(as);
    const old = world.row()!.refreshToken;
    await world.signInTo(as);
    await expect.poll(() => as.asked("/revoke").length).toBe(1);
    expect(new URLSearchParams(as.asked("/revoke")[0]!.body).get("token")).toBe(old);
    expect(as.valid.has((await world.token())!)).toBe(true);

    as.clients.set("mine", { redirectUris: [`${ORIGIN}/api/mcp-oauth/callback`] });
    use({ oauth: { client_id: "mine" } });
    await world.signInTo(as);
    await expect.poll(() => as.asked("/revoke").length).toBe(2);
    await world.signInTo(as);
    await world.servers();
    expect(as.asked("/revoke")).toHaveLength(2);
  });

  it("one whose entry lacks a vault key by now is still shown, and can be ended", async () => {
    use({ headers: { "x-key": "${KEY}" } });
    world.vault = { KEY: "v" };
    await world.signInTo(as);
    world.vault = {};
    expect(await world.servers()).toMatchObject([{ name: "mail", signedIn: true, account: {} }]);
    await world.request("DELETE", "/servers/mail");
    expect(await world.servers()).toEqual([]);
  });

  it("no answer holds a token, a code or a verifier", async () => {
    await world.signInTo(as);
    await world.servers();
    const { accessToken, refreshToken } = world.row()!;
    const code = as.tokenRequests("authorization_code")[0]!;
    for (const secret of [accessToken, refreshToken, code.get("code"), code.get("code_verifier")]) {
      expect(world.answers.join("\n")).not.toContain(secret);
    }
  });
});
