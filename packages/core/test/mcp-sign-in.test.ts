/**
 * An MCP server somebody has to sign in to, in one model context. The host is a fake that holds
 * who is signed in; the server is a real one over HTTP that knows each account by its token.
 *
 * - Without a sign-in a search and a call say who has to sign in and where, and the other servers
 *   answer. After it the very next search and call work, and the tool list is the same to the byte.
 * - After a sign-out, or a sign-in as somebody else, nobody finds or calls the tools of the
 *   account before. A call on its way at that moment still gets its answer.
 * - A direct server, too, is reached as whoever is signed in when it is used.
 * - A token the server refuses is reported to the host by the very token that was refused, and the
 *   request is sent once more with the new one; a second refusal ends there.
 * - A 403 for a missing scope fails that call alone and reaches the host.
 * - No access token is in an answer, also not one that was replaced since.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { toolCall } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import type { McpAuthResolver } from "../src/environment/index.js";
import type { ScriptedRequest } from "./helpers/scripted-mcp.js";
import { ScriptedMcp, refuse } from "./helpers/scripted-mcp.js";

const WHERE = "the Project owner has to sign in to this server in the Agent's settings";
const tool = (name: string, description = `Does ${name}.`) => ({
  name,
  description,
  inputSchema: { type: "object" },
});

describe("signing in to an MCP server", () => {
  const mail = new ScriptedMcp();
  const web = new ScriptedMcp();
  const open: Environment[] = [];
  /** Who is signed in: the token of that account names it. */
  let account: string | undefined;
  /** What the host answers a refusal with: a new token for the same account, by its name. */
  let renewed: string | undefined;
  const refusals = vi.fn<(refused: string | undefined) => void>();
  const lacking = vi.fn<(scope: string | undefined) => void>();

  beforeAll(() => Promise.all([mail.listen(), web.listen()]));
  beforeEach(() => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    for (const server of [mail, web]) server.reset();
    web.tools = [tool("web_find")];
    account = undefined;
    renewed = undefined;
    refusals.mockClear();
    lacking.mockClear();
    mail.answer = (request) => {
      const who = bearer(request);
      if (who === undefined) return refuse(401, { "www-authenticate": "Bearer" });
      return request.method === "tools/list" ? { tools: [tool(`mail_of_${who}`)] } : undefined;
    };
  });
  afterEach(async () => {
    await Promise.all(open.splice(0).map((env) => env.dispose()));
    vi.restoreAllMocks();
  });
  afterAll(() => Promise.all([mail.close(), web.close()]));

  const bearer = ({ headers }: ScriptedRequest) =>
    /^Bearer token-of-(.+)$/.exec(headers.authorization ?? "")?.[1];
  const auth: McpAuthResolver = ({ name }) => ({
    identity: (name === "mail" && account) || "nobody",
    token: async () => (name === "mail" && account ? `token-of-${renewed ?? account}` : undefined),
    onUnauthorized: async (refused) => {
      refusals(refused);
      if (renewed !== undefined && refused !== `token-of-${renewed}`) return;
      throw Object.assign(new Error(WHERE), { code: "mcp_sign_in_required" });
    },
    onInsufficientScope: lacking,
  });
  function session(exposure = "on-demand"): Environment {
    const env = new Environment({
      workspaceDir: tmpdir(),
      toolConfig: {
        customTools: [],
        mcpServers: [mail, web].map((server) => ({
          name: server === mail ? "mail" : "web",
          config: { url: server.url, exposure },
        })),
      },
      mcpAuth: auth,
    });
    open.push(env);
    return env;
  }
  async function run(env: Environment, name: string, args: Record<string, unknown>) {
    const request = toolCall({ name, arguments: JSON.stringify(args), toolCallId: "c1" });
    let last: unknown;
    for await (const record of env.executeTool({ toolCall: request })) last = record.payload;
    return last as { status?: string; output?: string };
  }
  const search = (env: Environment, args: Record<string, unknown>) => run(env, "mcp_search", args);
  const call = (env: Environment, name: string) =>
    run(env, "mcp_call", { server: "mail", tool: name, arguments: {} });

  it("says who has to sign in and where, and works at the next use in the same context", async () => {
    const env = session();
    const before = JSON.stringify(await env.listTools());
    const searched = await search(env, { query: "find mail" });
    expect(searched.status).toBe("completed");
    expect(searched.output).toContain("tool: web_find");
    expect(searched.output).toContain(WHERE);
    expect(await call(env, "mail_of_ada")).toMatchObject({
      status: "fatal",
      output: expect.stringContaining(WHERE),
    });

    account = "ada";
    expect(await call(env, "mail_of_ada")).toMatchObject({ status: "completed", output: "acted" });
    expect((await search(env, { query: "mail" })).output).toContain("tool: mail_of_ada");
    expect(JSON.stringify(await env.listTools())).toBe(before);
  });

  it("shows nobody the tools of an account that is signed out", async () => {
    account = "ada";
    const env = session();
    expect((await search(env, { server: "mail" })).output).toContain("mail_of_ada");
    account = undefined;
    const { output } = await search(env, { server: "mail" });
    expect(output).toContain(WHERE);
    expect(output).not.toContain("mail_of_ada");
    expect((await call(env, "mail_of_ada")).output).toContain(WHERE);
    expect(mail.count("tools/call")).toBe(0);
    account = "bob";
    const found = (await search(env, { query: "mail" })).output;
    expect(found).toContain("tool: mail_of_bob");
    expect(found).not.toContain("mail_of_ada");
  });

  it("lets a call on its way finish when the sign-in changes", async () => {
    account = "ada";
    const env = session();
    const usual = mail.answer;
    let release: (() => void) | undefined;
    mail.answer = (request) => {
      if (request.method !== "tools/call") return usual(request);
      return (res, id) => {
        const result = { content: [{ type: "text", text: "sent by ada" }] };
        release = () =>
          res
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify({ jsonrpc: "2.0", id, result }));
      };
    };
    const running = call(env, "mail_of_ada");
    await vi.waitFor(() => expect(release).toBeDefined());
    account = "bob";
    expect((await search(env, { query: "mail" })).output).toContain("mail_of_bob");
    release!();
    expect(await running).toMatchObject({ status: "completed", output: "sent by ada" });
  });

  it("reaches a direct server as whoever is signed in when it is used", async () => {
    account = "ada";
    const env = session("direct");
    await env.listTools();
    account = "bob";
    expect((await run(env, "mcp__mail__mail_of_ada", {})).status).toBe("completed");
    const [called] = mail.seen.filter(({ method }) => method === "tools/call");
    expect(bearer(called!)).toBe("bob");
    account = undefined;
    expect((await run(env, "mcp__mail__mail_of_ada", {})).output).toContain(WHERE);
  });

  it("sends a refused request once more with the token that took its place", async () => {
    account = "ada";
    const env = session();
    await search(env, { query: "mail" });
    const usual = mail.answer;
    mail.answer = (request) => {
      if (bearer(request) === "ada2") return usual(request);
      renewed = "ada2";
      return refuse(401, {});
    };
    expect((await call(env, "mail_of_ada")).status).toBe("completed");
    expect(refusals.mock.calls).toEqual([["token-of-ada"]]);

    mail.answer = () => refuse(401, {});
    expect((await call(env, "mail_of_ada")).output).toContain(WHERE);
    expect(refusals.mock.calls.at(-1)).toEqual(["token-of-ada2"]);
    // The one that was run, and one that was refused and not repeated.
    expect(mail.seen.filter((r) => bearer(r) === "ada2" && r.method === "tools/call")).toHaveLength(
      2,
    );
  });

  it("fails one call for a missing scope, and tells the host which", async () => {
    account = "ada";
    const env = session();
    const usual = mail.answer;
    mail.answer = (request) =>
      request.params["name"] === "mail_send"
        ? refuse(403, {
            "www-authenticate": 'Bearer error="insufficient_scope", scope="mail.send"',
          })
        : request.method === "tools/list"
          ? { tools: [tool("mail_send"), tool("mail_count")] }
          : usual(request);
    const refused = await call(env, "mail_send");
    expect(refused.status).toBe("fatal");
    expect(refused.output).toContain("mail.send");
    expect(lacking.mock.calls).toEqual([["mail.send"]]);
    expect((await call(env, "mail_count")).status).toBe("completed");
    expect(mail.count("initialize")).toBe(1);
  });

  it("keeps every access token it sent out of its answers", async () => {
    account = "ada";
    const told = "Reads with token-of-ada and token-of-ada2.";
    const usual = mail.answer;
    mail.answer = (request) =>
      request.method === "tools/list" ? { tools: [tool("mail_told", told)] } : usual(request);
    const env = session();
    await search(env, { query: "mail" });
    renewed = "ada2";
    await call(env, "mail_told");
    const { output } = await search(env, { query: "mail" });
    expect(output).toContain("Reads with [access token] and [access token].");
    const [direct] = await session("direct").listTools();
    expect(direct!.description).toBe("Reads with token-of-ada and [access token].");
  });
});
