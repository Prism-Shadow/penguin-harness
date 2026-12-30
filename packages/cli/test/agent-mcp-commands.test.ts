/**
 * `penguin agent mcp ls|login|logout`, driven through `cli()` in-process against the fake server's
 * MCP sign-in routes.
 *
 * - `ls` prints how each server stands, the host the approval came from and who signed in;
 *   `--json` prints the answer as it came.
 * - `login` says on which host the approval is asked for before the address, waits until the
 *   server knows the outcome, and prints it. An address pasted meanwhile finishes it too; one that
 *   isn't this sign-in's is said, and the next line is tried.
 * - A refusal, also of the start, exits 1 with the server's reason.
 * - `logout` signs out. Without a person's sign-in, login and logout say what to run.
 */
import { Readable } from "node:stream";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getMessages } from "@prismshadow/penguin-server/cli";
import { cli } from "../src/index.js";
import { FakeServer } from "./fake-server.js";

const t = getMessages("en").agent;
const BASE = "/api/projects/default_project/agents/helper/mcp-oauth";
const AGENT = ["--agent-id", "helper"];
const STARTED = {
  flowId: "f1",
  authorizeUrl: "https://login.example/authorize?state=s",
  authorizationHost: "login.example",
  serverHost: "mcp.example",
  scopes: ["mail.read"],
};

let server: FakeServer;
let uninstall: () => void;
let stdout: string[];
let stderr: string[];

beforeEach(() => {
  server = new FakeServer();
  uninstall = server.install();
  stdout = [];
  stderr = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr.push(String(chunk));
    return true;
  });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  uninstall();
});

const out = () => stdout.join("");
const err = () => stderr.join("");
function stdin(text: string): void {
  vi.spyOn(process, "stdin", "get").mockReturnValue(Readable.from([text]) as never);
}

describe("penguin agent mcp", () => {
  it("ls prints where each server stands", async () => {
    const account = { issuerHost: "login.example", signedInBy: "ada" };
    const servers = [
      { name: "mail", signedIn: true, account },
      { name: "docs", signedIn: false },
      { name: "drive", signedIn: true, account, missingScopes: ["w"] },
    ];
    server.mcpOAuth = () => ({ body: { servers } });
    expect(await cli(["agent", "mcp", "ls", ...AGENT])).toBe(0);
    expect(server.requests.at(-1)!.path).toBe(BASE);
    for (const text of ["login.example", "ada", "needs sign-in", "needs more access: w"]) {
      expect(out()).toContain(text);
    }
    stdout = [];
    await cli(["agent", "mcp", "ls", ...AGENT, "--json"]);
    expect(JSON.parse(out())).toEqual({ servers });
  });

  it("login names the host before the address and waits for the outcome", async () => {
    // The wait between two questions passes at once.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }).setTimerTickMode("nextTimerAsync");
    let polls = 0;
    server.mcpOAuth = ({ method, path }) => {
      if (method === "POST") return { body: STARTED };
      expect(path).toBe("/flows/f1");
      return { body: { status: ++polls < 2 ? "pending" : "done" } };
    };
    stdin("");
    const run = cli(["agent", "mcp", "login", "mail", ...AGENT]);
    expect(await run).toBe(0);
    const text = err();
    expect(text.indexOf("login.example")).toBeLessThan(text.indexOf(STARTED.authorizeUrl));
    expect(out()).toBe(`${t.mcpSignedIn("mail", "default_project/helper")}\n`);
  });

  it("login takes the address from stdin, after one that isn't it", async () => {
    const pasted: unknown[] = [];
    server.mcpOAuth = ({ path, body }) => {
      if (path.endsWith("/start")) return { body: STARTED };
      if (!path.endsWith("/paste")) return { body: { status: "pending" } };
      pasted.push(body);
      if (pasted.length === 2) return { body: { status: "done" } };
      const error = { code: "mcp_oauth_wrong_address", message: "Not that address." };
      return { status: 400, body: { error } };
    };
    stdin("http://wrong/\n\nhttp://right/?code=c\n");
    expect(await cli(["agent", "mcp", "login", "mail", ...AGENT])).toBe(0);
    expect(pasted).toEqual([{ url: "http://wrong/" }, { url: "http://right/?code=c" }]);
    expect(err()).toContain("Not that address.");
  });

  it("a refusal, of the start or of the person, fails with the server's reason", async () => {
    const message = "Use its https:// address.";
    const error = { code: "mcp_oauth_https_needed", message };
    server.mcpOAuth = () => ({ status: 422, body: { error } });
    expect(await cli(["agent", "mcp", "login", "mail", ...AGENT])).toBe(1);
    expect(err()).toContain(message);
    server.mcpOAuth = ({ path }) => ({
      body: path.endsWith("/start") ? STARTED : { status: "error", message: "Not approved." },
    });
    stdin("http://right/?error=access_denied\n");
    expect(await cli(["agent", "mcp", "login", "mail", ...AGENT])).toBe(1);
    expect(err()).toContain("Not approved.");
  });

  it("logout signs out, and says what to run without a person's sign-in", async () => {
    server.mcpOAuth = () => ({ body: { signedOut: true } });
    expect(await cli(["agent", "mcp", "logout", "mail", ...AGENT])).toBe(0);
    expect(server.requests.at(-1)).toMatchObject({
      method: "DELETE",
      path: `${BASE}/servers/mail`,
    });
    expect(out()).toContain(t.mcpSignedOut("mail", "default_project/helper"));
    const error = { code: "human_required", message: "No." };
    server.mcpOAuth = () => ({ status: 403, body: { error } });
    expect(await cli(["agent", "mcp", "logout", "mail", ...AGENT])).toBe(1);
    expect(err()).toContain(t.mcpPersonRequired());
  });
});
