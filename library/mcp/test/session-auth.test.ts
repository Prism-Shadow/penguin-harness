/**
 * A Session's connection to a server somebody signed in to: core's own MCP client, with the
 * credentials the host keeps.
 *
 * - Nobody signed in: the server is reported as waiting for a sign-in, and a later sign-in serves
 *   the next context.
 * - The token expires while the Session is connected, or is refused: the call goes through with a
 *   new one, and parallel calls cause one refresh.
 * - A 403 for a scope fails that call, says which permission is missing, and leaves the others.
 * - The grant is revoked: the call says that a sign-in is needed.
 * - A server that repeats its token in a result: neither that token nor one of before a refresh
 *   comes through.
 * - What was handed out for one sign-in serves that one alone: after it, or before it, there is no
 *   token and no second try, and nobody after a sign-out is another nobody than before.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { McpToolProvider, SIGN_IN_CHANGED } from "@prismshadow/penguin-core";
import { mcpServerAuth } from "../src/session-auth.js";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { McpWorld } from "./world.js";

let as: FakeAuthorizationServer;
let mcp: FakeMcpServer;
let world: McpWorld;
let provider: McpToolProvider;
const HOUR = 3_600_000;

beforeEach(async () => {
  as = await new FakeAuthorizationServer().listen();
  as.iss = as.origin;
  mcp = await new FakeMcpServer(as).listen();
  mcp.toolScopes.set("send", "mail.send");
  world = new McpWorld();
  world.entries = [{ name: "mail", config: { url: mcp.url } }];
  provider = new McpToolProvider(world.entries, {
    auth: (server) => mcpServerAuth(world.credentials, { projectId: "p1", agentId: "a1" }, server),
    warn: () => {},
  });
});
afterEach(async () => {
  await provider.close();
  world.close();
  await Promise.all([as.close(), mcp.close()]);
});

async function call(tool: string): Promise<string> {
  const found = await provider.resolveTool(`mcp__mail__${tool}`);
  let text = "";
  const run = found!.execute({}, {
    toolCallId: "c1",
    signal: new AbortController().signal,
  } as never);
  for await (const record of run) text += JSON.stringify(record);
  return text;
}

const authNow = () =>
  mcpServerAuth(
    world.credentials,
    { projectId: "p1", agentId: "a1" },
    { name: "mail", url: mcp.url },
  );

describe("one sign-in's credentials", () => {
  const changed = { code: SIGN_IN_CHANGED };

  it("give nobody the token of who signs in later, and one account none of the next", async () => {
    const nobody = authNow();
    expect(await nobody.token()).toBeUndefined();
    await world.signInTo(as);
    await expect(nobody.token()).rejects.toMatchObject(changed);
    await expect(nobody.onUnauthorized({ status: 401 }, undefined)).rejects.toMatchObject(changed);

    const first = authNow();
    const token = await first.token();
    expect(as.valid.has(token!)).toBe(true);
    await world.signInTo(as);
    await expect(first.token()).rejects.toMatchObject(changed);
    await expect(first.onUnauthorized({ status: 401 }, token)).rejects.toMatchObject(changed);
    first.onInsufficientScope!({ status: 403, scope: "mail.send" });
    expect(world.repo.get(world.ref())!.wantedScope).toBeNull();
  });

  it("change while a renewal is on its way: it hands out nothing", async () => {
    await world.signInTo(as);
    const auth = authNow();
    world.now += HOUR;
    let release!: () => void;
    as.hold = new Promise((done) => (release = done));
    const asked = auth.token();
    await expect.poll(() => as.tokenRequests("refresh_token").length).toBe(1);
    await world.request("DELETE", "/servers/mail");
    release();
    await expect(asked).rejects.toMatchObject(changed);
  });

  it("name nobody anew after each sign-out", async () => {
    const names = [authNow().identity];
    for (let i = 0; i < 2; i++) {
      await world.signInTo(as);
      names.push(authNow().identity);
      await world.request("DELETE", "/servers/mail");
      names.push(authNow().identity);
      expect(authNow().identity).toBe(names.at(-1));
    }
    expect(new Set(names).size).toBe(5);
  });
});

describe("a Session's MCP requests", () => {
  it("without a sign-in the server waits for one; the next context has its tools", async () => {
    expect(await provider.listTools()).toEqual([]);
    expect(provider.connectResults()[0]).toMatchObject({
      status: "fatal",
      error_code: "mcp_sign_in_required",
    });
    // The Session learned what the settings show, without another request.
    expect(await world.state()).toBe("sign_in");
    await world.signInTo(as);
    provider.reconfigure(world.entries);
    expect((await provider.listTools()).map((t) => t.name)).toEqual([
      "mcp__mail__echo",
      "mcp__mail__send",
    ]);
  });

  it("an expired and a refused token are replaced under way, once for parallel calls", async () => {
    await world.signInTo(as);
    await provider.listTools();
    world.now += HOUR;
    await Promise.all([call("echo"), call("echo"), call("echo")]);
    expect(as.tokenRequests("refresh_token")).toHaveLength(1);
    world.now += HOUR / 2;
    as.valid.clear();
    await Promise.all([call("echo"), call("echo"), call("echo")]);
    expect(as.tokenRequests("refresh_token")).toHaveLength(2);
    expect(await world.state()).toBe("connected");
  });

  it("a missing scope fails one call and offers more access; other calls go on", async () => {
    mcp.challenge = { scope: "mail.read" };
    await world.signInTo(as);
    await provider.listTools();
    await expect(call("send")).rejects.toThrow("mail.send");
    expect(await call("echo")).toContain("ok");
    expect((await world.servers())[0]).toMatchObject({
      state: "connected",
      wantedScopes: ["mail.send"],
    });
    expect(as.tokenRequests("refresh_token")).toEqual([]);
  });

  it("a revoked grant asks for a sign-in; a passing failure doesn't", async () => {
    await world.signInTo(as);
    await provider.listTools();
    world.now += HOUR;
    as.tokenFailure = { status: 503, body: {} };
    await expect(call("echo")).rejects.toThrow("could not be renewed just now");
    as.tokenFailure = { status: 400, body: { error: "invalid_grant" } };
    await expect(call("echo")).rejects.toThrow("sign in to this server");
    expect(await world.state()).toBe("sign_in_again");
  });

  it("no token comes through a result, one of before a refresh included", async () => {
    await world.signInTo(as);
    await provider.listTools();
    const first = (await world.credentials.token(world.ref()))!;
    world.now += HOUR;
    mcp.repeats = [first];
    const text = await call("echo");
    expect(text).toContain("[access token]");
    const secrets = world.credentials.secrets(world.ref());
    expect(secrets).toContain(first);
    for (const secret of secrets) expect(text).not.toContain(secret);
  });
});
