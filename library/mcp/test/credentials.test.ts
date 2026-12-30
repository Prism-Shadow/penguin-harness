/**
 * The credential a running Session uses, against a server that lets each refresh token be used once.
 *
 * - Given an expired token, ten Sessions and two generations of the platform cause one refresh, and
 *   what they get is already stored. Parallel requests refused with one token renew it once.
 * - Given a refresh that fails for a passing reason, the credential stays: a token that is still
 *   good is used, an expired one is an error for now, and the next request tries again.
 * - Given a database that takes no writes, no refresh token is spent.
 * - Given an answer that the grant or the client is gone, a new token that is refused at once, or
 *   an expired token without a refresh token, a person has to sign in again, and the old tokens
 *   are gone.
 * - Given a token that is refused while it is being renewed, the sign-in stays.
 * - What a Session holds serves one sign-in: after a sign-out or another sign-in it gives no token.
 * - Given a sign-out during a refresh, the refreshed tokens are not kept.
 * - Given another address, issuer or Agent, there is no token; a slash at the end of an issuer
 *   makes no other one.
 * - The credential goes with the Agent, the Project, and an entry that is removed, moved or given
 *   another issuer, and its tokens are given back. One
 *   whose vault key is missing keeps it.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { SIGN_IN_REQUIRED } from "@prismshadow/penguin-core";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { McpWorld } from "./world.js";

const HOUR = 60 * 60_000;
let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let world: McpWorld;

beforeEach(async () => {
  as = await new FakeAuthorizationServer().listen();
  mcp = await new FakeMcpServer(as).listen();
  world = new McpWorld();
  world.entries = [{ name: "mail", config: { url: mcp.url } }];
});
afterEach(async () => {
  world.close();
  await Promise.all([as.close(), mcp.close()]);
});

const refreshes = () => as.tokenRequests("refresh_token");
/** Holds the authorization server's token answers until the returned function is called. */
const holdTokens = () => {
  let release!: () => void;
  as.hold = new Promise((done) => (release = done));
  return release;
};
const asksForSignIn = async () => {
  expect(await world.servers()).toMatchObject([{ signedIn: false, account: {} }]);
  expect(world.row()).toMatchObject({ accessToken: null, refreshToken: null });
};

describe("renewing", () => {
  it("ten Sessions over two generations of the platform cause one refresh", async () => {
    await world.signInTo(as);
    const old = await world.token();
    world.now += HOUR;
    const other = world.generation();
    const release = holdTokens();
    const asked = Array.from({ length: 10 }, (_, i) =>
      world.auth(i % 2 === 0 ? world.credentials : other).token(),
    );
    await expect.poll(() => refreshes().length).toBe(1);
    release();
    const got = new Set(await Promise.all(asked));
    expect(got.size).toBe(1);
    expect(got).not.toContain(old);
    expect(refreshes()).toHaveLength(1);
    expect(refreshes()[0]!.get("resource")).toBe(mcp.url);
    expect(got).toContain(world.row()!.accessToken);
  });

  it("parallel requests refused with the same token renew it once", async () => {
    await world.signInTo(as);
    const auth = world.auth();
    const old = await auth.token();
    await Promise.all([1, 2, 3].map(() => auth.onUnauthorized(old)));
    // A late answer about the old token finds the new one in place.
    await auth.onUnauthorized(old);
    expect(refreshes()).toHaveLength(1);
    expect(await auth.token()).not.toBe(old);
  });

  it.each([
    ["the connection breaks", "hang-up" as const],
    ["the server has an error", { status: 503, body: { error: "temporarily_unavailable" } }],
    ["the answer makes no sense", { status: 400, body: "?" }],
  ])("when %s the credential stays, and the next request tries again", async (_name, failure) => {
    await world.signInTo(as);
    const old = await world.token();
    as.tokenFailure = failure;
    world.now += HOUR - 20_000;
    expect(await world.token()).toBe(old);
    world.now += 40_000;
    await expect(world.token()).rejects.toThrow("Try again");
    expect(world.row()).toMatchObject({ accessToken: old });
    as.tokenFailure = null;
    // A server that hung up may have taken the refresh token, so only the others are asked again.
    if (failure !== "hang-up") expect(as.valid.has((await world.token())!)).toBe(true);
  });

  it("costs no refresh token while the database takes no writes", async () => {
    await world.signInTo(as);
    world.now += HOUR;
    world.db.exec("PRAGMA query_only = ON");
    await expect(world.token()).rejects.toThrow("Try again");
    expect(refreshes()).toEqual([]);
    world.db.exec("PRAGMA query_only = OFF");
    expect(as.valid.has((await world.token())!)).toBe(true);
  });

  it("goes on for a token that is refused meanwhile", async () => {
    as.expiresIn = 60;
    await world.signInTo(as);
    world.now += 60_000;
    const old = await world.token();
    world.now += 40_000;
    const release = holdTokens();
    const auth = world.auth();
    expect(await auth.token()).toBe(old);
    const again = auth.onUnauthorized(old);
    release();
    await again;
    expect(await auth.token()).not.toBe(old);
  });

  it("isn't tried for a token whose lifetime nobody named, or is longer than any date", async () => {
    for (const lifetime of [undefined, 1e15]) {
      as.expiresIn = lifetime;
      await world.signInTo(as);
      world.now += 1000 * HOUR;
      expect(await world.token()).toMatch(/^access-/);
    }
    expect(refreshes()).toEqual([]);
  });
});

describe("the end of a sign-in", () => {
  it.each(["invalid_grant", "invalid_client", "unauthorized_client"])(
    "%s asks for a new one, and that one works",
    async (error) => {
      await world.signInTo(as);
      world.now += HOUR;
      as.tokenFailure = { status: 400, body: { error } };
      expect(await world.token()).toBeUndefined();
      await asksForSignIn();
      as.tokenFailure = null;
      expect(await world.signInTo(as)).toEqual({ status: "done" });
      expect(as.valid.has((await world.token())!)).toBe(true);
    },
  );

  it("comes with a new token that is refused at once, instead of renewing for ever", async () => {
    await world.signInTo(as);
    const auth = world.auth();
    await auth.onUnauthorized(await auth.token());
    await expect(auth.onUnauthorized(await auth.token())).rejects.toMatchObject({
      code: SIGN_IN_REQUIRED,
    });
    expect(refreshes()).toHaveLength(1);
    await asksForSignIn();
  });

  it("comes with expiry or a refusal where there is no refresh token", async () => {
    as.refreshable = false;
    await world.signInTo(as);
    await expect(world.auth().onUnauthorized(await world.token())).rejects.toMatchObject({
      code: SIGN_IN_REQUIRED,
    });
    await asksForSignIn();
    await world.signInTo(as);
    world.now += HOUR;
    expect(await world.token()).toBeUndefined();
    await asksForSignIn();
  });
});

describe("whom a credential serves", () => {
  it("one sign-in: nobody gets the token of who signs in later, and one account none of the next", async () => {
    const nobody = world.auth();
    expect(await nobody.token()).toBeUndefined();
    await world.signInTo(as);
    const first = world.auth();
    await expect(nobody.token()).rejects.toThrow("changed");
    await world.signInTo(as);
    await expect(first.token()).rejects.toThrow("changed");
    await expect(first.onUnauthorized("any")).rejects.toThrow("changed");
    expect(new Set([nobody, first, world.auth()].map(({ identity }) => identity)).size).toBe(3);
  });

  it("nobody, when a sign-out overtook its refresh: the new tokens are given back", async () => {
    await world.signInTo(as);
    world.now += HOUR;
    const release = holdTokens();
    const asked = world.token();
    await expect.poll(() => refreshes().length).toBe(1);
    await world.request("DELETE", "/servers/mail");
    release();
    await expect(asked).rejects.toThrow("changed");
    expect(world.row()).toBeUndefined();
    await expect.poll(() => as.tokens()).toBe(0);
  });

  it("the same address and issuer of the same Agent", async () => {
    await world.signInTo(as);
    const agent = { projectId: "p1", agentId: "a1" };
    const of = (server: object, agentId = "a1") =>
      world.credentials
        .authFor({ ...agent, agentId }, { name: "mail", url: mcp.url, ...server })
        .token();
    expect(await of({ issuer: `${as.origin}/` })).toMatch(/^access-/);
    expect(await of({ issuer: "https://other.example" })).toBeUndefined();
    expect(await of({ url: `${mcp.origin}/other` })).toBeUndefined();
    expect(await of({}, "a2")).toBeUndefined();
  });

  it("the entry it was made for, until that is removed or moved, or its Agent or Project goes", async () => {
    const entry = world.entries[0]!;
    const headers = { "x-key": "${KEY}" };
    const kept = async (act: () => unknown) => {
      world.entries = [entry];
      world.vault = { KEY: "v" };
      await world.signInTo(as);
      await act();
      await world.credentials.prune("p1", "a1");
      return world.row() !== undefined;
    };
    expect(await kept(() => world.entries.push({ name: "new", config: { url: mcp.url } }))).toBe(
      true,
    );
    // Without its vault key nobody can tell whether the address is still the same.
    expect(
      await kept(() => {
        world.entries = [{ name: "mail", config: { url: mcp.url, headers } }];
        world.vault = {};
      }),
    ).toBe(true);
    expect(await kept(() => (world.entries = []))).toBe(false);
    expect(
      await kept(() => {
        world.entries = [{ name: "mail", config: { url: `${mcp.origin}/moved` } }];
      }),
    ).toBe(false);
    expect(
      await kept(() => {
        const oauth = { issuer: "https://other.example" };
        world.entries = [{ name: "mail", config: { url: mcp.url, oauth } }];
      }),
    ).toBe(false);
    await expect.poll(() => as.tokens()).toBe(0);
    expect(await kept(() => world.credentials.deleteByAgent("p1", "a1"))).toBe(false);
    expect(await kept(() => world.db.exec("DELETE FROM projects"))).toBe(false);
  });
});
