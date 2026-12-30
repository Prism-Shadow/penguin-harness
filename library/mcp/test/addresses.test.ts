/**
 * Where a sign-in may be led. The MCP server and its authorization server write the addresses.
 *
 * - Given a server on the internet, nothing in the private network or on this machine is asked:
 *   written out, in another spelling, or behind a name.
 * - The hosts the entry itself names are asked wherever they are, over https.
 * - Given an entry at a literal local address, its neighbours are reached, over http too. A cloud
 *   metadata service never is.
 * - A redirect isn't followed; a huge or endless answer ends.
 * - The entry's own headers go to the MCP server and to nobody else.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { signInFetch } from "../src/sign-in-fetch.js";
import { FakeAuthorizationServer, FakeMcpServer } from "./fakes.js";
import { McpWorld } from "./world.js";

const NAMES: Record<string, string[]> = {
  "login.example": ["93.184.216.34"],
  "proxied.example": ["198.18.0.7"],
  "rebound.example": ["93.184.216.34", "127.0.0.1"],
  "metadata.example": ["169.254.169.254"],
  "login.corp": ["10.0.0.5"],
};
const lookup = async (name: string) => (NAMES[name] ?? []).map((address) => ({ address }));

afterEach(() => vi.unstubAllGlobals());

describe("the addresses of a sign-in", () => {
  const PUBLIC = { url: "https://mcp.example/mcp" };
  const HERE = { url: "http://127.0.0.1:3000/mcp" };
  const HOME = { url: "http://192.168.1.5/mcp" };
  it.each([
    [PUBLIC, "https://login.example/", true],
    [PUBLIC, "https://proxied.example/", true],
    [PUBLIC, "http://login.example/", false],
    [PUBLIC, "https://10.0.0.1/", false],
    [PUBLIC, "https://2130706433/", false],
    [PUBLIC, "https://[::ffff:10.0.0.1]/", false],
    [PUBLIC, "https://[fe80::1]/", false],
    [PUBLIC, "https://localhost/", false],
    [PUBLIC, "https://login.corp/", false],
    [PUBLIC, "https://rebound.example/", false],
    [PUBLIC, "https://metadata.example/", false],
    [PUBLIC, "file:///etc/passwd", false],
    [{ url: "https://login.corp/mcp" }, "https://login.corp/token", true],
    [{ url: "https://login.corp/mcp" }, "http://login.corp/token", false],
    [{ ...PUBLIC, issuer: "https://login.corp" }, "https://login.corp/token", true],
    [HERE, "http://localhost:4000/", true],
    [HERE, "http://login.example/", false],
    [HERE, "http://169.254.169.254/", false],
    [HOME, "http://192.168.1.6/", true],
    [HOME, "http://127.0.0.1/", false],
  ])("%j may lead to %s: %s", async (entry, target, isAllowed) => {
    const sent = vi.fn(async () => new Response("{}"));
    vi.stubGlobal("fetch", sent);
    const asked = signInFetch(entry, { lookup })(target);
    if (isAllowed) expect((await asked).status).toBe(200);
    else await expect(asked).rejects.toMatchObject({ code: "unsafe_address" });
    expect(sent).toHaveBeenCalledTimes(isAllowed ? 1 : 0);
  });

  it("hands a redirect back, and ends an answer that is too large or never does", async () => {
    const as = await new FakeAuthorizationServer().listen();
    try {
      const ask = signInFetch({ url: as.origin }, { timeoutMs: 200 });
      const answer = vi.spyOn(as, "answer" as never) as unknown as {
        mockImplementation(
          act: (seen: unknown, res: import("node:http").ServerResponse) => void,
        ): void;
      };
      answer.mockImplementation((_seen, res) => void res.writeHead(302, { location: "/on" }).end());
      expect((await ask(as.origin)).status).toBe(302);
      expect(as.seen).toHaveLength(1);
      answer.mockImplementation((_seen, res) => void res.end("x".repeat(1024 * 1024 + 1)));
      await expect(ask(as.origin)).rejects.toMatchObject({ code: "unreachable" });
      answer.mockImplementation((_seen, res) => void res.write("x"));
      await expect(ask(as.origin)).rejects.toMatchObject({ code: "unreachable" });
    } finally {
      await as.close();
    }
  });
});

describe("a whole sign-in", () => {
  it("stops at a metadata service, and sends the entry's headers to the MCP server alone", async () => {
    const as = await new FakeAuthorizationServer().listen();
    const mcp = await new FakeMcpServer(as).listen();
    const world = new McpWorld();
    try {
      world.entries = [
        { name: "mail", config: { url: mcp.url, headers: { "x-api-key": "k-123" } } },
      ];
      expect(await world.signInTo(as)).toEqual({ status: "done" });
      expect(mcp.asked("/mcp")[0]!.headers["x-api-key"]).toBe("k-123");
      expect(JSON.stringify([...as.seen, ...mcp.asked("/.well-known")])).not.toContain("k-123");

      const metadata = "https://169.254.169.254";
      const unsafe = async () => (await world.refusal()).code;
      as.metadata = { registration_endpoint: `${metadata}/register` };
      expect(await unsafe()).toBe("mcp_oauth_unsafe_address");
      mcp.resourceMetadata = { authorization_servers: [metadata] };
      expect(await unsafe()).toBe("mcp_oauth_unsafe_address");
      mcp.challenge = { resource_metadata: `${metadata}/` };
      expect(await unsafe()).toBe("mcp_oauth_unsafe_address");
    } finally {
      world.close();
      await Promise.all([as.close(), mcp.close()]);
    }
  });
});
