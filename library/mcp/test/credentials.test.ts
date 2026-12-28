/**
 * The credential a running Session uses, against a server that lets each refresh token be used once.
 *
 * - Given a token about to expire, ten Sessions and two generations of the platform cause one
 *   refresh, and what they get is already stored.
 * - Given a refresh that fails for a passing reason, the credential stays: a token that is still
 *   good is used, an expired one is an error for now, and the next request tries again.
 * - A request that still holds a valid token doesn't wait long for the new one.
 * - Given a database that takes no writes, no refresh token is spent; given one that fails while
 *   the answer is on its way, the new tokens are used and stored as soon as it works again.
 * - Given invalid_client, the tokens stay: the server asks to be signed in to again, the client the
 *   entry names by then is tried too, and a later request tries again, once a minute.
 * - Given a clock that was set back, or a lifetime no date can hold, nothing is lost.
 * - An answer that comes after a sign-out and a new sign-in, even at another server, changes nothing
 *   of the new one: no token, no state, whether the database takes writes or not.
 * - Given a server that answers from the private network where it was a public one at the sign-in,
 *   that one renewal goes there too, and nothing of it is stored; one that still answers publicly
 *   opens nothing, and neither does the sign-out after a private answer.
 * - Given a credential for a plain http address on the internet, its token is not handed out.
 * - Signing out, and an entry that is gone or has another address, drops what is remembered of the
 *   server's tools.
 * - Given invalid_grant, a refused new token, or an expired token without a refresh token, the
 *   server asks to be signed in to again, and the old tokens are gone.
 * - Given an entry with another address or issuer, no token is handed out for it; a slash at the
 *   end of the issuer makes no other one.
 * - Given a 403 for a scope, nothing is lost, and the next sign-in asks for both.
 * - Given a sign-out during a refresh, the refreshed tokens are not kept.
 * - Deleting the Agent or the Project, or moving the entry, drops the credential.
 */
import net from "node:net";
import { Agent } from "undici";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { McpWorld } from "./world.js";

let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let world: McpWorld;
const HOUR = 3_600_000;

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

const refreshes = () => as.tokenRequests("refresh_token");
const token = () => world.credentials.token(world.ref());

describe("renewing", () => {
  it("ten Sessions over two generations of the platform cause one refresh", async () => {
    await world.signInTo(as);
    const old = await token();
    world.now += HOUR;
    const other = world.generation();
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    const asked = Array.from({ length: 10 }, (_, i) =>
      (i % 2 === 0 ? world.credentials : other).token(world.ref()),
    );
    await expect.poll(() => refreshes().length).toBe(1);
    release();
    const got = new Set(await Promise.all(asked));
    expect(got.size).toBe(1);
    expect([...got][0]).not.toBe(old);
    expect(refreshes()).toHaveLength(1);
    // Stored before use: whoever reads next finds the same one.
    expect(await token()).toBe([...got][0]);
    expect(refreshes()[0]!.get("resource")).toBe(mcp.url);
  });

  it("parallel requests refused with the same token renew it once", async () => {
    await world.signInTo(as);
    const old = (await token())!;
    const again = await Promise.all(
      [1, 2, 3].map(() => world.credentials.refused(world.ref(), { token: old })),
    );
    expect(again).toEqual([true, true, true]);
    // A late answer about the old token finds the new one in place.
    expect(await world.credentials.refused(world.ref(), { token: old })).toBe(true);
    expect(refreshes()).toHaveLength(1);
    expect(world.credentials.secrets(world.ref())).toContain(old);
  });

  it.each([
    ["the connection breaks", "hang-up" as const],
    ["the server has an error", { status: 503, body: { error: "temporarily_unavailable" } }],
    ["the answer makes no sense", { status: 400, body: "?" }],
  ])("when %s the credential stays, and the next request tries again", async (_name, failure) => {
    await world.signInTo(as);
    const old = await token();
    as.tokenFailure = failure;
    world.now += HOUR - 20_000;
    expect(await token()).toBe(old);
    world.now += 40_000;
    await expect(token()).rejects.toMatchObject({ code: "mcp_credential_unavailable" });
    expect(await world.state()).toBe("unreachable");
    if (failure !== "hang-up") {
      as.tokenFailure = null;
      expect(as.valid.has((await token())!)).toBe(true);
      expect(await world.state()).toBe("connected");
    }
  });

  it("a token whose lifetime nobody named is used until it is refused", async () => {
    as.expiresIn = undefined;
    await world.signInTo(as);
    world.now += 1000 * HOUR;
    expect(await token()).toMatch(/^access-/);
    expect(refreshes()).toEqual([]);
  });
});

describe("a renewal that can't go its way", () => {
  /** Holds the authorization server's token answers until the returned function is called. */
  const holdTokens = () => {
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    return release;
  };
  const stored = () => world.repo.get(world.ref())!;

  it("a request with a valid token goes out with it while the renewal takes its time", async () => {
    await world.signInTo(as);
    const old = await token();
    world.now += HOUR - 20_000;
    const release = holdTokens();
    expect(await token()).toBe(old);
    release();
    await expect.poll(() => stored().accessToken).not.toBe(old);
    expect(refreshes()).toHaveLength(1);
  });

  it("a database that takes no writes costs no refresh token", async () => {
    await world.signInTo(as);
    world.now += HOUR;
    world.db.exec("PRAGMA query_only = ON");
    await expect(token()).rejects.toMatchObject({ code: "mcp_credential_unavailable" });
    expect(refreshes()).toEqual([]);
    world.db.exec("PRAGMA query_only = OFF");
    expect(as.valid.has((await token())!)).toBe(true);
    expect(await world.state()).toBe("connected");
  });

  it("tokens the database didn't take are used, by every generation, and stored once it does", async () => {
    await world.signInTo(as);
    const before = stored();
    world.now += HOUR;
    const release = holdTokens();
    const asked = token();
    await expect.poll(() => refreshes().length).toBe(1);
    world.db.exec("PRAGMA query_only = ON");
    release();
    const fresh = (await asked)!;
    expect(as.valid.has(fresh)).toBe(true);
    expect(stored().refreshToken).toBe(before.refreshToken);
    expect(await world.generation().token(world.ref())).toBe(fresh);
    expect(world.credentials.secrets(world.ref())).toContain(before.refreshToken);
    // The token at hand has run out as well: nothing more is asked that couldn't be kept.
    world.now += HOUR;
    await expect(token()).rejects.toMatchObject({ code: "mcp_credential_unavailable" });
    expect(refreshes()).toHaveLength(1);
    world.db.exec("PRAGMA query_only = OFF");
    expect(as.valid.has((await token())!)).toBe(true);
    expect(refreshes()).toHaveLength(2);
    expect(stored().accessToken).toBe(await token());
  });

  it("a sign-out gives unsaved tokens back", async () => {
    await world.signInTo(as);
    world.now += HOUR;
    const release = holdTokens();
    const asked = token();
    await expect.poll(() => refreshes().length).toBe(1);
    world.db.exec("PRAGMA query_only = ON");
    release();
    await asked;
    world.db.exec("PRAGMA query_only = OFF");
    world.signIn.signOut("p1", "a1", "mail");
    await expect.poll(() => as.asked("/revoke").length).toBe(1);
    expect(await token()).toBeUndefined();
    await expect.poll(() => as.tokens()).toBe(0);
  });

  it.each(["invalid_client", "unauthorized_client"])(
    "%s keeps the tokens, asks for a sign-in, and is tried again once a minute",
    async (error) => {
      await world.signInTo(as);
      const { refreshToken } = stored();
      world.now += HOUR;
      as.tokenFailure = { status: 401, body: { error } };
      expect(await token()).toBeUndefined();
      expect(await world.state()).toBe("sign_in_again");
      expect(world.signIn.signedIn("p1", "a1")).toEqual([]);
      // The request that went out without a token is answered 401 and must not be sent again.
      expect(await world.credentials.refused(world.ref(), {})).toBe(false);
      expect(stored().refreshToken).toBe(refreshToken);
      world.now += 59_000;
      expect(await token()).toBeUndefined();
      expect(refreshes()).toHaveLength(1);
      as.tokenFailure = null;
      world.now += 1_000;
      expect(as.valid.has((await token())!)).toBe(true);
      expect(await world.state()).toBe("connected");
    },
  );

  it("renews with the secret the entry has now, and only then", async () => {
    as.clients.set("mine", {
      redirectUris: ["http://127.0.0.1:7364/api/mcp-oauth/callback"],
      secret: "one",
    });
    const oauth = { client_id: "mine", client_secret: "${SECRET}", issuer: as.origin };
    world.entries = [{ name: "mail", config: { url: mcp.url, oauth } }];
    world.vault = { SECRET: "one" };
    await world.signInTo(as);
    as.clients.get("mine")!.secret = "two";
    world.vault = { SECRET: "two" };
    world.now += HOUR;
    expect(as.valid.has((await token())!)).toBe(true);
    expect(refreshes()).toHaveLength(2);
    world.now += HOUR;
    await token();
    expect(refreshes()).toHaveLength(3);
  });

  it("a new sign-in after a refused client registers anew", async () => {
    await world.signInTo(as);
    as.tokenFailure = { status: 401, body: { error: "invalid_client" } };
    world.now += HOUR;
    await token();
    as.tokenFailure = null;
    as.clients.clear();
    expect((await world.signInTo(as)).status).toBe("done");
    expect(await world.state()).toBe("connected");
    expect(as.asked("/register")).toHaveLength(2);
  });

  it("after the clock was set back, a refused token is renewed instead of ending the sign-in", async () => {
    await world.signInTo(as);
    world.now += 24 * HOUR;
    const old = (await token())!;
    world.now -= 22 * HOUR;
    expect(await world.credentials.refused(world.ref(), { token: old })).toBe(true);
    expect(await world.state()).toBe("connected");
  });

  it("a lifetime that no date can hold is a long one", async () => {
    as.expiresIn = 1e15;
    expect((await world.signInTo(as)).status).toBe("done");
    world.now += 1000 * HOUR;
    expect(await token()).toMatch(/^access-/);
    expect(refreshes()).toEqual([]);
  });
});

describe("an answer that comes late", () => {
  let as2: FakeAuthorizationServer;
  let mcp2: FakeMcpServer;
  beforeEach(async () => {
    as2 = await new FakeAuthorizationServer().listen();
    as2.iss = as2.origin;
    mcp2 = await new FakeMcpServer(as2).listen();
  });
  afterEach(() => Promise.all([as2.close(), mcp2.close()]));

  /** Signs in at the first server, lets a renewal hang, and signs in at the second in its place. */
  async function overtaken() {
    await world.signInTo(as);
    world.now += HOUR;
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    const late = token().catch(() => undefined);
    await expect.poll(() => refreshes().length).toBe(1);
    await world.request("DELETE", "/servers/mail");
    world.entries = [{ name: "mail", config: { url: mcp2.url } }];
    expect((await world.signInTo(as2)).status).toBe("done");
    return { release, late };
  }

  it.each([["takes", "OFF"] as const, ["does not take", "ON"] as const])(
    "never puts its tokens in the new sign-in's place while the database %s writes",
    async (_word, readOnly) => {
      as.metadata = { revocation_endpoint: undefined };
      const { release, late } = await overtaken();
      const mine = await token();
      world.db.exec(`PRAGMA query_only = ${readOnly}`);
      release();
      expect(as.valid.has((await late) ?? "")).toBe(false);
      expect(await token()).toBe(mine);
      expect(as2.valid.has(mine!)).toBe(true);
      world.db.exec("PRAGMA query_only = OFF");
      expect(await token()).toBe(mine);
      expect(world.credentials.secrets(world.ref()).length).toBeGreaterThan(2);
    },
  );

  it.each([
    [401, "invalid_client"],
    [400, "invalid_grant"],
    [503, "temporarily_unavailable"],
  ])("%s %s says nothing about the new sign-in", async (status, error) => {
    const { release, late } = await overtaken();
    as.tokenFailure = { status, body: { error } };
    release();
    await late;
    expect(await world.state()).toBe("connected");
    // Not even once its own token has run out.
    world.now += HOUR;
    expect(await world.state()).toBe("connected");
    expect(as2.valid.has((await token())!)).toBe(true);
  });
});

describe("where the server is", () => {
  let scheme = "https";
  const contacted: string[] = [];
  const resolved: string[] = [];
  const reach = () => world.repo.get(world.ref())!.reach;
  /** A sign-in at a server on the internet by name; its token endpoint has a private address. */
  async function away(
    answersFrom: () => string,
    revocation?: string,
    ssoAnswersFrom = () => "10.0.0.6",
  ) {
    world.close();
    contacted.length = 0;
    resolved.length = 0;
    const { port } = new URL(mcp.url);
    world = new McpWorld({
      lookup: async (host) => {
        resolved.push(host);
        const address =
          host === "mcp.corp.example"
            ? answersFrom()
            : host === "sso.corp.example"
              ? ssoAnswersFrom()
              : "10.0.0.9";
        return [{ address, family: 4 }];
      },
      // Whatever address is admitted, the connection is made to the server of this test.
      openDispatcher: (resolve) =>
        new Agent({
          // Without TLS for https too: this test has no certificate for the name.
          connect: ({ hostname, port: to }, done) =>
            resolve(hostname, {}, (err) => {
              if (err !== null) return done(err, null);
              contacted.push(hostname);
              const socket = net.connect(Number(to), "127.0.0.1", () => done(null, socket));
            }),
        }),
    });
    const url = `${scheme}://mcp.corp.example:${port}/mcp`;
    world.entries = [{ name: "mail", config: { url } }];
    // As a sign-in from outside left it: the same server, seen at a public address.
    const metadata = {
      issuer: as.origin,
      authorization_endpoint: `${as.origin}/authorize`,
      token_endpoint: `https://sso.corp.example:${new URL(as.origin).port}/token`,
      response_types_supported: ["code"],
      ...(revocation !== undefined ? { revocation_endpoint: revocation } : {}),
    };
    world.repo.save(
      {
        ...world.ref(),
        serverUrl: url,
        reach: "public",
        issuer: as.origin,
        metadata,
        client: { client_id: "c" },
        resource: url,
        scope: null,
        accessToken: "old",
        refreshToken: "refresh",
        accessExpiresAt: new Date(world.now).toISOString(),
        signedInBy: "owner",
      },
      new Date(world.now).toISOString(),
    );
    return { ...world.ref(), url };
  }

  it("is learned again for each renewal that may not go where it has to, and not stored", async () => {
    const ref = await away(() => "10.0.0.5");
    as.grantRefresh("refresh", ref.url);
    for (const probes of [1, 2]) {
      expect(as.valid.has((await world.credentials.token(ref))!)).toBe(true);
      expect(refreshes()).toHaveLength(probes);
      expect(mcp.seen).toHaveLength(probes);
      expect(reach()).toBe("public");
      world.now += HOUR;
    }
  });

  it("opens nothing at the sign-out for one private answer of a public server", async () => {
    let mcpAnswer = "10.0.0.5";
    let ssoAnswer = "10.0.0.6";
    const ref = await away(
      () => mcpAnswer,
      "https://wiki.corp.example/admin/action",
      // Private when the renewal is refused, public once the server has answered privately.
      () => {
        const now = ssoAnswer;
        ssoAnswer = "93.184.216.34";
        return now;
      },
    );
    as.grantRefresh("refresh", ref.url);
    expect(as.valid.has((await world.credentials.token(ref))!)).toBe(true);
    expect(mcp.seen).toHaveLength(1);
    expect(reach()).toBe("public");
    mcpAnswer = "93.184.216.34";
    world.signIn.signOut("p1", "a1", "mail");
    await expect.poll(() => resolved).toContain("wiki.corp.example");
    await new Promise((done) => setTimeout(done, 20));
    expect(contacted).toEqual(["mcp.corp.example", "sso.corp.example"]);
    expect(world.repo.get(ref)).toBeUndefined();
  });

  it("hands out no token for a plain http address on the internet", async () => {
    scheme = "http";
    const ref = await away(() => "93.184.216.34");
    scheme = "https";
    expect(await world.credentials.token(ref)).toBeUndefined();
    expect(world.credentials.identity(ref)).toBe("nobody");
    expect(await world.credentials.refused(ref, { token: "old" })).toBe(false);
    expect(contacted).toEqual([]);
    expect(await world.state()).toBe("sign_in");
  });

  it("stays public for a server that answers publicly", async () => {
    const ref = await away(() => "93.184.216.34");
    await expect(world.credentials.token(ref)).rejects.toThrow();
    expect(reach()).toBe("public");
    expect(mcp.seen).toHaveLength(1);
    expect(mcp.bearers()).toEqual([]);
  });
});

describe("the end of a sign-in", () => {
  it("invalid_grant asks for a new sign-in and drops the tokens; that sign-in works again", async () => {
    await world.signInTo(as);
    as.tokenFailure = { status: 400, body: { error: "invalid_grant" } };
    world.now += HOUR;
    expect(await token()).toBeUndefined();
    expect(await world.state()).toBe("sign_in_again");
    expect(await token()).toBeUndefined();
    expect(refreshes()).toHaveLength(1);
    as.tokenFailure = null;
    await world.signInTo(as);
    expect(await world.state()).toBe("connected");
  });

  it("a token refused right after it was renewed ends the sign-in instead of renewing for ever", async () => {
    await world.signInTo(as);
    expect(await world.credentials.refused(world.ref(), { token: (await token())! })).toBe(true);
    expect(await world.credentials.refused(world.ref(), { token: (await token())! })).toBe(false);
    expect(refreshes()).toHaveLength(1);
    expect(await world.state()).toBe("sign_in_again");
  });

  it("without a refresh token, expiry or a refusal ends it", async () => {
    as.refreshable = false;
    await world.signInTo(as);
    world.now += HOUR;
    expect(await token()).toBeUndefined();
    expect(await world.state()).toBe("sign_in_again");
    await world.signInTo(as);
    expect(await world.credentials.refused(world.ref(), { token: (await token())! })).toBe(false);
    expect(await world.state()).toBe("sign_in_again");
  });
});

describe("whom a credential is for", () => {
  it("another address, issuer or Agent gets none", async () => {
    await world.signInTo(as);
    const ref = world.ref();
    for (const other of [
      { ...ref, url: `${mcp.origin}/other` },
      { ...ref, url: "https://evil.example/mcp" },
      { ...ref, issuer: "https://evil.example" },
      { ...ref, agentId: "a2" },
      { ...ref, server: "other" },
    ]) {
      expect(await world.credentials.token(other)).toBeUndefined();
      expect(await world.credentials.refused(other, {})).toBe(false);
    }
    // The same address, spelled another way, is the same server.
    expect(await world.credentials.token({ ...ref, url: `${mcp.url}#part` })).toBeDefined();
  });

  it.each([
    ["signed out", () => world.request("DELETE", "/servers/mail")],
    [
      "the entry has another address",
      () => void (world.entries = [{ name: "mail", config: { url: `${mcp.url}2` } }]),
    ],
    ["the entry is gone", () => void (world.entries = [])],
  ])("drops what is remembered of the server's tools: %s", async (_name, act) => {
    await world.signInTo(as);
    expect(world.forgotten).toEqual([]);
    await act();
    await world.signIn.entriesEdited("p1", "a1");
    expect(world.forgotten).toContain("mail");
    expect(world.repo.listByAgent("p1", "a1")).toEqual([]);
  });

  it("an issuer written with a slash at its end is the same one", async () => {
    const oauth = { issuer: `${as.origin}/` };
    world.entries = [{ name: "mail", config: { url: mcp.url, oauth } }];
    expect((await world.signInTo(as)).status).toBe("done");
    expect(await world.state()).toBe("connected");
    expect(await token()).toBeDefined();
  });

  it("a scope refusal loses nothing, and the next sign-in asks for the union", async () => {
    mcp.challenge = { scope: "read" };
    await world.signInTo(as);
    world.credentials.scopeRefused(world.ref(), { scope: "write" });
    world.credentials.scopeRefused(world.ref(), { scope: "read" });
    expect((await world.servers())[0]).toMatchObject({
      state: "connected",
      wantedScopes: ["write"],
    });
    const started = await world.start();
    expect(new URL(started.authorizeUrl).searchParams.get("scope")).toBe("read write");
    await world.land(as.approve(started.authorizeUrl));
    await world.poll(started.flowId);
    expect((await world.servers())[0]).not.toHaveProperty("wantedScopes");
  });

  it("tokens of a refresh that a sign-out overtook are not kept, and are given back", async () => {
    await world.signInTo(as);
    world.now += HOUR;
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    const asked = token();
    await expect.poll(() => refreshes().length).toBe(1);
    world.signIn.signOut("p1", "a1", "mail");
    release();
    expect(await asked).toBeUndefined();
    await expect.poll(() => as.asked("/revoke").length).toBe(2);
    expect(await token()).toBeUndefined();
  });

  it("goes with the Agent, with the Project, and with an entry that is removed or moved", async () => {
    const rows = () => world.db.prepare("SELECT * FROM mcp_credentials").all().length;
    await world.signInTo(as);
    const saved = world.entries;
    await world.signIn.entriesEdited("p1", "a1");
    expect(rows()).toBe(1);
    world.entries = [{ name: "mail", config: { url: "https://elsewhere.example/" } }];
    await world.signIn.entriesEdited("p1", "a1");
    expect(rows()).toBe(0);
    world.entries = saved;
    await world.signInTo(as);
    world.credentials.deleteByAgent("p1", "other");
    expect(rows()).toBe(1);
    world.credentials.deleteByAgent("p1", "a1");
    expect(rows()).toBe(0);
    await world.signInTo(as);
    world.db.exec("DELETE FROM projects WHERE project_id = 'p1'");
    expect(rows()).toBe(0);
  });
});
