/**
 * Where a sign-in may be led. The MCP server and its authorization server write the addresses.
 *
 * - Given a server on the internet, metadata at a private, loopback or link-local address is not
 *   fetched: written out, in another spelling, behind a DNS name, or through a redirect.
 * - Given an entry that itself is on this machine or a private network, its neighbours are reached,
 *   a cloud metadata service never.
 * - Given a server whose name is answered with a private address now and a public one then, the
 *   private network stays closed: only a server that itself answers from there opens it.
 * - Plain http is used only where the address is local: spelled out, or a name's that answered from
 *   there. A name answered from this machine opens nothing beside itself. On the internet an entry's own server is only asked whether it wants a sign-in.
 * - The entry's own headers go to the MCP server and to nobody else.
 * - An endless or huge answer ends.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Agent } from "undici";
import { admitsUrl, learnReach, policyFor, zoneOfAddress } from "../src/address-policy.js";
import { GuardedFetch, UnreachableError, UnsafeAddressError } from "../src/guarded-fetch.js";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { answeredWith, McpWorld } from "./world.js";

const names: Record<string, string> = {
  "mcp.example": "93.184.216.34",
  "rebound.example": "127.0.0.1",
  "metadata.example": "169.254.169.254",
  "mcp.corp": "10.0.0.5",
  "mcp.here": "127.0.0.1",
};
const lookup = async (host: string) => [{ address: names[host] ?? "93.184.216.34", family: 4 }];

describe("addresses", () => {
  it.each([
    ["127.0.0.1", "loopback"],
    ["::1", "loopback"],
    ["::ffff:127.0.0.1", "loopback"],
    ["::ffff:7f00:1", "loopback"],
    ["64:ff9b::a00:1", "private"],
    ["2002:a00:1::", "private"],
    ["10.1.2.3", "private"],
    ["100.64.0.1", "private"],
    ["fd00::1", "private"],
    ["169.254.169.254", "forbidden"],
    ["::ffff:169.254.169.254", "forbidden"],
    ["fe80::1%en0", "forbidden"],
    ["0.0.0.0", "forbidden"],
    ["::", "forbidden"],
    ["224.0.0.1", "forbidden"],
    ["93.184.216.34", "public"],
    ["2606:4700::1111", "public"],
    // What a desktop proxy answers every name with.
    ["198.18.0.7", "public"],
  ])("%s is %s", (address, zone) => {
    expect(zoneOfAddress(address)).toBe(zone);
  });

  it.each([
    ["https://mcp.example/mcp", "https://10.0.0.1/", false],
    ["https://mcp.example/mcp", "https://127.0.0.1/", false],
    ["https://mcp.example/mcp", "https://2130706433/", false],
    ["https://mcp.example/mcp", "https://[::ffff:10.0.0.1]/", false],
    ["https://mcp.example/mcp", "https://localhost/", false],
    ["https://mcp.example/mcp", "http://login.example/", false],
    ["https://mcp.example/mcp", "https://user:pw@login.example/", false],
    ["https://mcp.example/mcp", "file:///etc/passwd", false],
    ["https://mcp.example/mcp", "https://login.example/", true],
    ["http://127.0.0.1:3000/mcp", "http://localhost:4000/", true],
    ["http://127.0.0.1:3000/mcp", "https://10.0.0.1/", true],
    ["http://127.0.0.1:3000/mcp", "http://login.example/", false],
    ["http://192.168.1.5/mcp", "http://192.168.1.6/", true],
    ["http://192.168.1.5/mcp", "http://127.0.0.1/", false],
    ["http://192.168.1.5/mcp", "https://169.254.169.254/", false],
    ["https://mcp.corp/mcp", "https://10.0.0.6/", true],
    ["https://mcp.corp/mcp", "http://10.0.0.6/", false],
    ["http://mcp.example/mcp", "http://mcp.example/revoke", false],
    ["http://93.184.216.34/mcp", "http://93.184.216.34/revoke", false],
    ["http://mcp.example/mcp", "https://login.example/", true],
    ["http://unasked.example/mcp", "http://unasked.example/revoke", false],
    ["http://mcp.corp/mcp", "http://mcp.corp/revoke", true],
    ["http://mcp.corp/mcp", "http://10.0.0.6/", false],
    ["http://mcp.here/mcp", "http://mcp.here/revoke", true],
    ["http://mcp.here/mcp", "https://127.0.0.1/", false],
    ["http://mcp.here/mcp", "https://10.0.0.6/", false],
    ["https://mcp.here/mcp", "https://10.0.0.6/", false],
  ])("a server at %s may lead to %s: %s", async (entry, target, allowed) => {
    const policy = policyFor(entry);
    const known = names[new URL(entry).hostname];
    if (known !== undefined) learnReach(policy, [zoneOfAddress(known)]);
    expect(admitsUrl(policy, new URL(target))).toBe(allowed);
  });

  it("a name is a private one only while every answer comes from there, or an earlier sign-in saw it", () => {
    const policy = policyFor("https://mcp.corp/mcp");
    expect(policy.reach).toBe("public");
    learnReach(policy, ["private"]);
    expect(policy.reach).toBe("private");
    learnReach(policy, ["private", "public"]);
    learnReach(policy, ["private"]);
    expect(policy.reach).toBe("public");
    expect(policyFor("https://mcp.corp/mcp", "private").reach).toBe("private");
    expect(policyFor("https://127.0.0.1/", "public").reach).toBe("loopback");
  });
});

describe("the connection", () => {
  let server: Server;
  let origin: string;
  let hits: number;
  let respond: (path: string, res: import("node:http").ServerResponse) => void;

  beforeEach(async () => {
    hits = 0;
    respond = (_path, res) => res.end("{}");
    server = createServer((req, res) => {
      hits += 1;
      respond(req.url!, res);
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterEach(async () => {
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
  });

  it("a name that resolves to this machine or to a metadata service is not connected to", async () => {
    const guarded = new GuardedFetch({ lookup });
    const fetchFn = guarded.for(guarded.policy("https://mcp.example/mcp"));
    const { port } = new URL(origin);
    await expect(fetchFn(`https://rebound.example:${port}/`)).rejects.toBeInstanceOf(
      UnsafeAddressError,
    );
    await expect(fetchFn("https://metadata.example/")).rejects.toBeInstanceOf(UnsafeAddressError);
    expect(hits).toBe(0);
  });

  it("a server on the internet doesn't open the private network by what its name is answered with", async () => {
    let answers = ["10.0.0.9"];
    const tried: string[] = [];
    const guarded = new GuardedFetch({
      lookup: async (host) =>
        (host === "evil.example" ? answers : ["10.0.0.20"]).map((address) => ({
          address,
          family: 4,
        })),
      // Whatever address is admitted, the connection is made to the server of this test.
      openDispatcher: (resolve) =>
        new Agent({
          connect: {
            lookup: ((host: string, options: object, done: (...a: unknown[]) => void) =>
              resolve(host, options, (err, found) => {
                if (err === null) tried.push(host);
                if (err !== null) done(err, "");
                else if (host === "evil.example" && answers[0]!.startsWith("10.")) {
                  done(new Error("nobody there"), "");
                } else done(null, [{ address: "127.0.0.1", family: 4 }]);
              })) as never,
          },
        }),
    });
    const { port } = new URL(origin);
    const policy = guarded.policy(`http://evil.example:${port}/mcp`);
    const fetchFn = guarded.for(policy);
    const probe = guarded.for(policy, { probe: true });
    const vault = () => fetchFn(`https://vault.corp:${port}/v1`, { method: "POST" });
    // A lookup alone opens nothing, and neither does a public answer after it.
    await expect(probe(`http://evil.example:${port}/`)).rejects.toBeInstanceOf(UnreachableError);
    await expect(vault()).rejects.toBeInstanceOf(UnsafeAddressError);
    answers = ["93.184.216.34"];
    expect((await probe(`http://evil.example:${port}/`)).status).toBe(200);
    await expect(vault()).rejects.toBeInstanceOf(UnsafeAddressError);
    expect(tried).toEqual(["evil.example", "evil.example"]);
  });

  it("plain http to a server seen in the private network ends when its name leads out of it", async () => {
    let answer = "10.0.0.5";
    const guarded = new GuardedFetch(answeredWith(() => answer));
    const url = `http://mcp.corp:${new URL(origin).port}/token`;
    const policy = guarded.policy(url);
    await expect(guarded.for(policy)(url)).rejects.toBeInstanceOf(UnsafeAddressError);
    await guarded.for(policy, { probe: true })(url);
    expect((await guarded.for(policy)(url)).status).toBe(200);
    answer = "93.184.216.34";
    await expect(guarded.for(policy)(url)).rejects.toBeInstanceOf(UnsafeAddressError);
    expect(hits).toBe(2);
  });

  it.each([
    ["http://nas.local/mcp", ["fe80::1%en0", "192.168.1.5"], true],
    ["http://nas.local/mcp", ["::1", "127.0.0.1"], true],
    ["http://nas.local/mcp", ["192.168.1.5", "93.184.216.34"], false],
    ["http://nas.local/mcp", ["169.254.169.254"], false],
    ["http://nas.local/mcp", [], false],
    ["http://93.184.216.34/mcp", [], false],
    ["http://127.0.0.1/mcp", [], true],
    ["https://mcp.example/mcp", ["93.184.216.34"], true],
  ])("a token may go to %s answered with %j: %s", async (url, addresses, safe) => {
    const guarded = new GuardedFetch({
      lookup: async () => addresses.map((address) => ({ address, family: 4 })),
    });
    expect(await guarded.isSafeToSend(url)).toBe(safe);
  });

  it("a redirect is handed back, never followed", async () => {
    respond = (path, res) => {
      if (path === "/") res.writeHead(302, { location: "/elsewhere" });
      res.end();
    };
    const guarded = new GuardedFetch();
    const response = await guarded.for(guarded.policy(origin))(origin);
    expect(response.status).toBe(302);
    expect(hits).toBe(1);
  });

  it("an answer that is too large, or never ends, fails", async () => {
    const guarded = new GuardedFetch();
    const policy = guarded.policy(origin);
    respond = (_path, res) => res.end("x".repeat(1024 * 1024 + 1));
    await expect(guarded.for(policy)(origin)).rejects.toBeInstanceOf(UnreachableError);
    respond = (_path, res) => void res.write("x");
    await expect(guarded.for(policy, { timeoutMs: 50 })(origin)).rejects.toThrow("timed out");
    // A stream's headers are enough to learn whether it asks for a sign-in.
    expect((await guarded.for(policy, { probe: true })(origin)).status).toBe(200);
  });
});

describe("a sign-in that is led astray", () => {
  let as: FakeAuthorizationServer;
  let mcp: FakeMcpServer;
  let world: McpWorld;

  beforeEach(async () => {
    as = await new FakeAuthorizationServer().listen();
    mcp = await new FakeMcpServer(as).listen();
    world = new McpWorld();
    world.entries = [{ name: "mail", config: { url: mcp.url, headers: { "x-api-key": "k-123" } } }];
  });
  afterEach(async () => {
    world.close();
    await Promise.all([as.close(), mcp.close()]);
  });

  it.each([
    [
      "its resource metadata",
      () => (mcp.challenge = { resource_metadata: "http://169.254.169.254/" }),
    ],
    [
      "its authorization server",
      () => (mcp.resourceMetadata = { authorization_servers: ["https://169.254.169.254"] }),
    ],
    [
      "the registration endpoint",
      () => (as.metadata = { registration_endpoint: "https://169.254.169.254/register" }),
    ],
  ])("stops when %s is a cloud metadata service", async (_name, arrange) => {
    arrange();
    const res = await world.request("POST", "/servers/mail/start", {});
    expect(res.status).toBe(422);
    expect(await res.json()).toMatchObject({ error: { code: "mcp_oauth_unsafe_address" } });
  });

  it("sends the entry's headers to the MCP server only, and not to its metadata address either", async () => {
    as.iss = as.origin;
    expect((await world.signInTo(as)).status).toBe("done");
    expect(mcp.asked("/mcp")[0]!.headers["x-api-key"]).toBe("k-123");
    expect(JSON.stringify([...as.seen, ...mcp.asked("/.well-known")])).not.toContain("k-123");
  });
});
