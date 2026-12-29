/** One Agent with MCP entries, its sign-in routes mounted as the server mounts them, and a clock. */
import net from "node:net";
import { Hono } from "hono";
import { Agent } from "undici";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { MCPServerConfig } from "@prismshadow/penguin-core";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { PROJECTS_SCHEMA } from "../../project/src/schema.js";
import { McpCredentialsService } from "../src/credentials-service.js";
import { readMcpEntries } from "../src/entry.js";
import { GuardedFetch, type GuardedFetchOptions } from "../src/guarded-fetch.js";
import type { McpServerRef } from "../src/mcp.js";
import { McpCredentialsRepo } from "../src/repos/mcp-credentials.js";
import { mcpClientDocumentRoutes, mcpOAuthCallbackRoutes, mcpOAuthRoutes } from "../src/routes.js";
import { MCP_SCHEMA } from "../src/schema.js";
import { McpSignInService } from "../src/sign-in-service.js";
import type {
  McpServerSignIn,
  McpSignInFlowResponse,
  McpSignInStartResponse,
} from "../src/types.js";

const ORIGIN = "http://127.0.0.1:7364";
let worlds = 0;

/**
 * Every name is answered with what `address` says, or not at all; whatever is admitted is connected
 * to on this machine, https too without TLS. `contacted` gets the names, `proxied` leaves resolving
 * them to a proxy.
 */
export function answeredWith(
  address: (host: string) => string | readonly string[] | undefined,
  { contacted = [], proxied = false }: { contacted?: string[]; proxied?: boolean } = {},
): GuardedFetchOptions {
  return {
    lookup: async (host) => {
      const found = address(host);
      if (found === undefined) throw new Error("ENOTFOUND");
      return [found]
        .flat()
        .map((address) => ({ address, family: net.isIP(address.split("%")[0]!) }));
    },
    openDispatcher: (resolve) =>
      new Agent({
        connect: ({ hostname, port }, done) => {
          const connect = () => {
            contacted.push(hostname);
            const socket = net.connect(Number(port), "127.0.0.1", () => done(null, socket));
            socket.once("error", (err) => done(err, null));
          };
          if (proxied || net.isIP(hostname) !== 0) connect();
          else resolve(hostname, {}, (err) => (err !== null ? done(err, null) : connect()));
        },
      }),
  };
}

export class McpWorld {
  readonly db = openDatabase(":memory:", [AUTH_SCHEMA, PROJECTS_SCHEMA, MCP_SCHEMA]);
  readonly repo = new McpCredentialsRepo(this.db);
  now = Date.parse("2026-12-28T12:00:00.000Z");
  entries: MCPServerConfig[] = [];
  vault: Record<string, string> = {};
  /** The servers whose remembered tools were dropped. */
  readonly forgotten: string[] = [];
  readonly credentials: McpCredentialsService;
  readonly signIn: McpSignInService;
  readonly app = new Hono<AppEnv>();
  private readonly root = `/world-${++worlds}`;
  private readonly fetch: GuardedFetch;
  private readonly clock = { now: () => new Date(this.now) };

  constructor(options: GuardedFetchOptions = {}) {
    this.db.exec(
      "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('owner', 'h', 0, 'x');" +
        "INSERT INTO projects (project_id, owner_user_id, created_at) VALUES ('p1', 'owner', 'x');",
    );
    this.fetch = new GuardedFetch(options);
    this.credentials = this.generation();
    this.signIn = new McpSignInService({
      repo: this.repo,
      credentials: this.credentials,
      entries: async () => readMcpEntries(this.entries, this.vault),
      localOrigin: () => ORIGIN,
      fetch: this.fetch,
      clock: this.clock,
    });
    this.app.onError(handleError as never);
    this.app.route("/api/mcp-oauth/callback", mcpOAuthCallbackRoutes({ signIn: this.signIn }));
    const config = { trustProxy: false };
    this.app.route(
      "/api/mcp-oauth/client.json",
      mcpClientDocumentRoutes({ signIn: this.signIn, config }),
    );
    this.app.use("*", async (c, next) => {
      c.set("user", { userId: c.req.header("x-user") ?? "owner" } as never);
      c.set("sessionVia", (c.req.header("x-via") ?? "password") as SessionVia);
      await next();
    });
    const access = {
      requireProjectAccess: (userId: string) => {
        if (userId === "stranger") throw new HttpError(404, "project_not_found", "No.");
      },
      requireProjectOwner: (userId: string) => {
        access.requireProjectAccess(userId);
        if (userId !== "owner") throw new HttpError(403, "owner_required", "No.");
      },
    };
    this.app.route(
      "/api/projects/:projectId/agents/:agentId/mcp-oauth",
      mcpOAuthRoutes({ signIn: this.signIn, access, config }),
    );
  }

  /** Another instance over the same store, as a hot update leaves one beside the other. */
  generation(): McpCredentialsService {
    return new McpCredentialsService({
      repo: this.repo,
      entries: async () => readMcpEntries(this.entries, this.vault),
      catalogs: { forget: (_agent, server) => void this.forgotten.push(server) },
      patienceMs: 50,
      root: this.root,
      fetch: this.fetch,
      clock: this.clock,
    });
  }

  ref(server = "mail", agentId = "a1"): McpServerRef {
    const entry = readMcpEntries(this.entries, this.vault).find((e) => e.name === server)!;
    return {
      projectId: "p1",
      agentId,
      server,
      url: entry.url,
      ...(entry.issuer !== undefined ? { issuer: entry.issuer } : {}),
    };
  }

  request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    origin = ORIGIN,
  ): Promise<Response> {
    const url = path.startsWith("http")
      ? path
      : `${origin}/api/projects/p1/agents/a1/mcp-oauth${path}`;
    return Promise.resolve(
      this.app.request(url, {
        method,
        headers: { "content-type": "application/json", ...headers },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      }),
    );
  }

  async start(
    server = "mail",
    mode = "callback",
    origin = ORIGIN,
  ): Promise<McpSignInStartResponse> {
    const res = await this.request("POST", `/servers/${server}/start`, { mode }, {}, origin);
    if (res.status !== 200) throw new Error(`start answered ${res.status}: ${await res.text()}`);
    return (await res.json()) as McpSignInStartResponse;
  }

  async poll(flowId: string): Promise<McpSignInFlowResponse> {
    return (await (await this.request("GET", `/flows/${flowId}`)).json()) as McpSignInFlowResponse;
  }

  /** The browser's way back, without any session. */
  async land(address: string): Promise<Response> {
    return this.request("GET", address);
  }

  /** The whole sign-in, approved by the person. */
  async signInTo(
    as: { approve(url: string): string },
    server = "mail",
  ): Promise<McpSignInFlowResponse> {
    const started = await this.start(server);
    await this.land(as.approve(started.authorizeUrl));
    return this.poll(started.flowId);
  }

  async servers(check = false): Promise<McpServerSignIn[]> {
    const res = await this.request("GET", check ? "?check=1" : "");
    return ((await res.json()) as { servers: McpServerSignIn[] }).servers;
  }

  async state(check = false): Promise<string> {
    return (await this.servers(check))[0]!.state;
  }

  close(): void {
    this.db.close();
  }
}
