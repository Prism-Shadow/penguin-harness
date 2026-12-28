/**
 * Where a sign-in may be led. The MCP server and its authorization server write the addresses.
 *
 * - Given a server on the internet, metadata at a private, loopback or link-local address is not
 *   fetched: written out, in another spelling, behind a DNS name, or through a redirect.
 * - Given an entry that itself is on this machine or a private network, its neighbours are reached,
 *   a cloud metadata service never.
 * - The entry's own headers go to the MCP server and to nobody else.
 * - An endless or huge answer ends.
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { admitsUrl, policyFor, zoneOfAddress } from "../src/address-policy.js";
import { GuardedFetch, UnreachableError, UnsafeAddressError } from "../src/guarded-fetch.js";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { McpWorld } from "./world.js";

const names: Record<string, string> = {
  "mcp.example": "93.184.216.34",
  "rebound.example": "127.0.0.1",
  "metadata.example": "169.254.169.254",
  "mcp.corp": "10.0.0.5",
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
  ])("a server at %s may lead to %s: %s", async (entry, target, allowed) => {
    expect(admitsUrl(await policyFor(entry, lookup), new URL(target))).toBe(allowed);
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
    const fetchFn = guarded.for(await guarded.policy("https://mcp.example/mcp"));
    const { port } = new URL(origin);
    await expect(fetchFn(`https://rebound.example:${port}/`)).rejects.toBeInstanceOf(
      UnsafeAddressError,
    );
    await expect(fetchFn("https://metadata.example/")).rejects.toBeInstanceOf(UnsafeAddressError);
    expect(hits).toBe(0);
  });

  it("a redirect is handed back, never followed", async () => {
    respond = (path, res) => {
      if (path === "/") res.writeHead(302, { location: "/elsewhere" });
      res.end();
    };
    const guarded = new GuardedFetch();
    const response = await guarded.for(await guarded.policy(origin))(origin);
    expect(response.status).toBe(302);
    expect(hits).toBe(1);
  });

  it("an answer that is too large, or never ends, fails", async () => {
    const guarded = new GuardedFetch();
    const policy = await guarded.policy(origin);
    respond = (_path, res) => res.end("x".repeat(1024 * 1024 + 1));
    await expect(guarded.for(policy)(origin)).rejects.toBeInstanceOf(UnreachableError);
    respond = (_path, res) => void res.write("x");
    await expect(guarded.for(policy, { timeoutMs: 50 })(origin)).rejects.toThrow("timed out");
    // A stream's headers are enough to learn whether it asks for a sign-in.
    expect((await guarded.for(policy, { headersOnly: true })(origin)).status).toBe(200);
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
