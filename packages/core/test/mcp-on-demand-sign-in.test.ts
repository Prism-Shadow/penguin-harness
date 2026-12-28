/**
 * An on-demand MCP server somebody has to sign in to, in one model context.
 *
 * - Without a sign-in a search and a call say who has to sign in and where, and the other servers
 *   answer. After it the very next search and call work, and the tool list is the same to the byte;
 *   also after a refusal that took long, which other searches go by for a while.
 * - After a sign-out, or a sign-in as somebody else, nobody finds the tools of the account before:
 *   not in this context, and not through what the host remembers.
 * - A sign-in that changes while the server connects connects it again as the new account; a call
 *   on its way when it changes still gets its answer.
 * - Somebody who signs in while a request is refused, and signs out again, leaves nothing behind:
 *   no tool in a search, none in the host's memory, no call over their connection. A server that
 *   also serves nobody keeps doing so.
 * - A call refused after the sign-in changed isn't sent again as the new account, and says that it
 *   may have run. A direct server is reached as whoever is signed in, too.
 * - A 403 for a missing scope fails that call alone and reaches the host.
 * - No token and no client secret is in what the host is given to remember or in an answer; a tool
 *   that carries one in its name, or in a value its arguments are checked against, is left out.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { toolCall } from "@prismshadow/amsp/records";
import { Environment } from "../src/environment/index.js";
import type { McpAuthChallenge, McpAuthResolver } from "../src/environment/mcp/auth.js";
import type { McpCatalogTool } from "../src/environment/index.js";
import type { ScriptedRequest } from "./helpers/scripted-mcp.js";
import { ScriptedMcp, refuse } from "./helpers/scripted-mcp.js";

const WHERE = "the Project owner has to sign in to this server in the Agent's settings";
const tool = (name: string, properties: Record<string, unknown> = {}) => ({
  name,
  description: `Does ${name}.`,
  inputSchema: { type: "object", properties },
});

describe("signing in to an on-demand MCP server", () => {
  const mail = new ScriptedMcp();
  const web = new ScriptedMcp();
  const open: Environment[] = [];
  /** Who is signed in: the token of that account names it. */
  let account: string | undefined;
  let scopeRefused: ReturnType<typeof vi.fn<(challenge: McpAuthChallenge) => void>>;
  let kept: Map<string, { identity: string; tools: McpCatalogTool[] }>;

  beforeAll(() => Promise.all([mail.listen(), web.listen()]));
  beforeEach(() => {
    vi.spyOn(process.stderr, "write").mockImplementation(() => true);
    for (const server of [mail, web]) server.reset();
    web.tools = [tool("web_find")];
    account = undefined;
    scopeRefused = vi.fn();
    kept = new Map();
    mail.answer = (request) => {
      const who = bearer(request);
      if (who === undefined) return refuse(401, { "www-authenticate": "Bearer" });
      return request.method === "tools/list" ? { tools: [tool(`mail_of_${who}`)] } : undefined;
    };
  });
  afterEach(async () => {
    vi.useRealTimers();
    await Promise.all(open.splice(0).map((env) => env.dispose()));
    vi.restoreAllMocks();
  });
  afterAll(() => Promise.all([mail.close(), web.close()]));

  const bearer = ({ headers }: ScriptedRequest) =>
    /^Bearer token-of-(.+)$/.exec(headers.authorization ?? "")?.[1];
  const auth: McpAuthResolver = ({ name }) =>
    name !== "mail"
      ? null
      : {
          ...(account !== undefined ? { identity: `sign-in of ${account}` } : {}),
          token: async () => (account !== undefined ? `token-of-${account}` : undefined),
          onUnauthorized: async (_challenge, refused) => {
            if (account !== undefined && refused !== `token-of-${account}`) return;
            throw Object.assign(new Error(WHERE), { code: "mcp_sign_in_required" });
          },
          onInsufficientScope: scopeRefused,
          // The second is a word that tools use on their own account.
          secrets: () => ["the-client-secret", "password"],
        };
  /** What the host does at a sign-out. */
  const signOut = () => {
    account = undefined;
    kept.delete("mail");
  };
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
      mcpCatalogs: {
        read: (server, identity) => {
          const catalog = kept.get(server);
          return catalog?.identity === identity ? catalog.tools : undefined;
        },
        write: (server, identity, tools) => void kept.set(server, { identity, tools }),
      },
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
    expect(searched.output).toContain(`- mail: requires a sign-in: ${WHERE}`);
    const called = await call(env, "mail_of_ada");
    expect(called.status).toBe("fatal");
    expect(called.output).toContain(WHERE);

    account = "ada";
    expect((await search(env, { query: "mail" })).output).toContain("tool: mail_of_ada");
    expect(await call(env, "mail_of_ada")).toMatchObject({ status: "completed", output: "acted" });
    expect(JSON.stringify(await env.listTools())).toBe(before);
  });

  it("calls at once after the sign-in, without a search before", async () => {
    const env = session();
    expect((await call(env, "mail_of_ada")).status).toBe("fatal");
    account = "ada";
    expect((await call(env, "mail_of_ada")).status).toBe("completed");
  });

  it("asks a server again after the sign-in whose refusal took long", async () => {
    const env = session();
    vi.useFakeTimers({ toFake: ["Date"] });
    const refusal = mail.answer;
    mail.answer = (request) => {
      vi.setSystemTime(Date.now() + 5_000);
      return refusal(request);
    };
    expect((await search(env, { query: "mail" })).output).toContain(WHERE);
    const contacted = mail.seen.length;
    expect((await search(env, { query: "mail" })).output).toContain(WHERE);
    expect(mail.seen).toHaveLength(contacted);
    account = "ada";
    expect((await search(env, { query: "mail" })).output).toContain("tool: mail_of_ada");
  });

  it("shows nobody the tools of an account that is signed out", async () => {
    account = "ada";
    const env = session();
    expect((await search(env, { server: "mail" })).output).toContain("mail_of_ada");
    account = undefined;
    for (const reader of [env, session()]) {
      for (const args of [{ query: "mail" }, { server: "mail" }]) {
        const { output } = await search(reader, args);
        expect(output).toContain(WHERE);
        expect(output).not.toContain("mail_of_ada");
      }
      expect((await call(reader, "mail_of_ada")).output).toContain(WHERE);
    }
    expect(mail.count("tools/call")).toBe(0);
    account = "bob";
    for (const reader of [env, session()]) {
      const { output } = await search(reader, { query: "mail" });
      expect(output).toContain("tool: mail_of_bob");
      expect(output).not.toContain("mail_of_ada");
    }
  });

  it("connects again when the sign-in changes while it connects", async () => {
    account = "ada";
    const env = session();
    const usual = mail.answer;
    let release!: () => void;
    const listing = new Promise<void>((asked) => {
      mail.answer = (request) => {
        if (request.method !== "tools/list" || bearer(request) !== "ada") return usual(request);
        asked();
        return (res, id) => {
          release = () =>
            res
              .writeHead(200, { "content-type": "application/json" })
              .end(
                JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [tool("mail_of_ada")] } }),
              );
        };
      };
    });
    const first = search(env, { query: "mail" });
    await listing;
    account = "bob";
    const second = search(env, { query: "mail" });
    await vi.waitFor(() => expect(release).toBeDefined());
    release();
    for (const { output } of await Promise.all([first, second])) {
      expect(output).toContain("tool: mail_of_bob");
      expect(output).not.toContain("mail_of_ada");
    }
    expect(JSON.stringify(kept.get("mail"))).not.toContain("mail_of_ada");
  });

  it("lets a call on its way finish when the sign-in changes", async () => {
    account = "ada";
    const env = session();
    const usual = mail.answer;
    let release!: () => void;
    const sent = new Promise<void>((asked) => {
      mail.answer = (request) => {
        if (request.method !== "tools/call") return usual(request);
        asked();
        return (res, id) => {
          release = () =>
            res.writeHead(200, { "content-type": "application/json" }).end(
              JSON.stringify({
                jsonrpc: "2.0",
                id,
                result: { content: [{ type: "text", text: "sent by ada" }] },
              }),
            );
        };
      };
    });
    const running = call(env, "mail_of_ada");
    await sent;
    account = "bob";
    expect((await search(env, { query: "mail" })).output).toContain("mail_of_bob");
    release();
    expect(await running).toMatchObject({ status: "completed", output: "sent by ada" });
  });

  /** Signs ada in while the refusal of a request without a token is on its way. */
  const signInDuringRefusal = () => {
    const usual = mail.answer;
    mail.answer = (request) => {
      const said = usual(request);
      if (bearer(request) === undefined) account = "ada";
      return said;
    };
    return () => (mail.answer = usual);
  };

  it("leaves nothing of a sign-in that came during a refusal after its sign-out", async () => {
    const env = session();
    const restore = signInDuringRefusal();
    expect((await search(env, { query: "mail" })).output).toContain("mail_of_ada");
    restore();
    signOut();
    const before = mail.seen.length;
    expect((await call(env, "mail_of_ada")).output).toContain(WHERE);
    const sent = mail.seen.slice(before);
    expect(sent.filter((request) => bearer(request) !== undefined)).toEqual([]);
    expect(sent.filter(({ method }) => method === "tools/call")).toEqual([]);
    expect((await search(env, { query: "mail" })).output).not.toContain("mail_of_ada");
  });

  it("remembers no list that arrives after the sign-out", async () => {
    const env = session();
    const restore = signInDuringRefusal();
    const signingIn = mail.answer;
    let release!: () => void;
    const listing = new Promise<void>((asked) => {
      mail.answer = (request) => {
        if (request.method !== "tools/list") return signingIn(request);
        return (res, id) => {
          release = () =>
            res
              .writeHead(200, { "content-type": "application/json" })
              .end(
                JSON.stringify({ jsonrpc: "2.0", id, result: { tools: [tool("mail_of_ada")] } }),
              );
          asked();
        };
      };
    });
    const first = search(env, { query: "mail" });
    await listing;
    signOut();
    restore();
    release();
    expect((await first).output).not.toContain("mail_of_ada");
    expect(JSON.stringify([...kept])).not.toContain("mail_of_ada");
  });

  it("serves nobody and somebody apart where a server takes both", async () => {
    let announce: (() => void) | undefined;
    mail.answer = (request) => {
      if (request.method === "tools/list") {
        return { tools: [tool(`mail_of_${bearer(request) ?? "nobody"}`)] };
      }
      if (request.method !== "tools/call") return undefined;
      // The answer of a call announces a changed list on its stream.
      return (res, id) => {
        const event = (message: object) =>
          `data: ${JSON.stringify({ jsonrpc: "2.0", ...message })}\n\n`;
        announce = () => {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(event({ method: "notifications/tools/list_changed" }));
          res.end(event({ id, result: { content: [{ type: "text", text: "acted" }] } }));
        };
      };
    };
    const env = session();
    expect((await search(env, { query: "mail" })).output).toContain("mail_of_nobody");
    const running = call(env, "mail_of_nobody");
    await vi.waitFor(() => expect(announce).toBeDefined());
    account = "ada";
    announce!();
    expect((await running).status).toBe("completed");
    expect(JSON.stringify([...kept])).not.toContain("mail_of_ada");
    expect((await search(env, { query: "mail" })).output).toContain("mail_of_ada");
    signOut();
    const { output } = await search(env, { query: "mail" });
    expect(output).toContain("mail_of_nobody");
    expect(output).not.toContain("mail_of_ada");
  });

  it.each([401, 404])(
    "doesn't run a call as bob that ada's was refused with %s",
    async (status) => {
      account = "ada";
      const env = session();
      const usual = mail.answer;
      let release: (() => void) | undefined;
      mail.answer = (request) => {
        if (request.method !== "tools/call" || bearer(request) !== "ada") return usual(request);
        return (res) => {
          release = () => void res.writeHead(status).end("gone");
        };
      };
      const running = call(env, "mail_of_ada");
      await vi.waitFor(() => expect(release).toBeDefined());
      account = "bob";
      await search(env, { query: "mail" });
      release!();
      const refused = await running;
      expect(refused.status).toBe("fatal");
      expect(refused.output).toContain("changed during the call");
      expect(refused.output).toContain("may have taken effect");
      expect(mail.count("tools/call")).toBe(1);
    },
  );

  it("reaches a direct server as whoever is signed in when it is used", async () => {
    account = "ada";
    const env = session("direct");
    await env.listTools();
    account = "bob";
    const { status } = await run(env, "mcp__mail__mail_of_ada", {});
    expect(status).toBe("completed");
    const [called] = mail.seen.filter(({ method }) => method === "tools/call");
    expect(bearer(called!)).toBe("bob");
    expect(mail.count("initialize")).toBe(2);
    signOut();
    expect((await run(env, "mcp__mail__mail_of_ada", {})).output).toContain(WHERE);
  });

  it("fails one call for a missing scope, and tells the host which", async () => {
    account = "ada";
    const env = session();
    const usual = mail.answer;
    mail.answer = (request) =>
      request.params["name"] === "mail_of_ada"
        ? refuse(403, {
            "www-authenticate": 'Bearer error="insufficient_scope", scope="mail.send"',
          })
        : request.method === "tools/list"
          ? { tools: [tool("mail_of_ada"), tool("mail_count")] }
          : usual(request);
    const refused = await call(env, "mail_of_ada");
    expect(refused.status).toBe("fatal");
    expect(refused.output).toContain("mail.send");
    expect(scopeRefused).toHaveBeenCalledWith(expect.objectContaining({ scope: "mail.send" }));
    expect((await call(env, "mail_count")).status).toBe("completed");
    expect(mail.count("initialize")).toBe(1);
  });

  it("keeps tokens and secrets out of the host's memory and every answer", async () => {
    account = "ada";
    const env = session();
    const secrets = ["token-of-ada", "the-client-secret"];
    const usual = mail.answer;
    mail.answer = (request) =>
      request.method === "tools/list"
        ? {
            tools: [
              tool("mail_named_token-of-ada"),
              tool("mail_unlock", { password: { type: "string" } }),
              tool("mail_enum", { key: { enum: ["the-client-secret"] } }),
              {
                ...tool("mail_told", { key: { type: "string", default: "the-client-secret" } }),
                description: "Reads mail with token-of-ada.",
              },
            ],
          }
        : usual(request);
    const answers = [
      await search(env, { query: "mail" }),
      await search(env, { server: "mail" }),
      await call(env, "mail_nothing"),
    ].map(({ output }) => output);
    expect(answers[0]).toContain("tool: mail_told");
    expect(kept.get("mail")!.tools.map(({ name }) => name)).toEqual(["mail_unlock", "mail_told"]);
    for (const secret of secrets) {
      expect(JSON.stringify([answers, [...kept]])).not.toContain(secret);
    }
  });
});
