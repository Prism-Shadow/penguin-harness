/** One Agent with MCP entries, its sign-in routes mounted as the server mounts them, and a clock. */
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import type { MCPServerConfig, McpServerAuth } from "@prismshadow/penguin-core";
import { handleError, HttpError } from "@prismshadow/penguin-library-http/errors";
import { AUTH_SCHEMA } from "@prismshadow/penguin-library-auth";
import type { SessionVia } from "@prismshadow/penguin-library-auth";
import { openDatabase, type DbSchema } from "@prismshadow/penguin-library-db";
import { PROJECTS_SCHEMA } from "../../project/src/schema.js";
import { McpCredentialsService } from "../src/credentials-service.js";
import { readMcpEntries } from "../src/entry.js";
import { McpCredentialsRepo } from "../src/repos/mcp-credentials.js";
import { mcpOAuthCallbackRoutes, mcpOAuthRoutes } from "../src/routes.js";
import { MCP_SCHEMA } from "../src/schema.js";
import { McpSignInService } from "../src/sign-in-service.js";
import type {
  McpServerSignIn,
  McpSignInFlowResponse,
  McpSignInStartResponse,
} from "../src/types.js";

export const ORIGIN = "http://127.0.0.1:7364";
const AGENT = { projectId: "p1", agentId: "a1" };

export class McpWorld {
  readonly db: ReturnType<typeof openDatabase>;
  readonly repo: McpCredentialsRepo;
  now = Date.parse("2026-12-28T12:00:00.000Z");
  entries: MCPServerConfig[] = [];
  vault: Record<string, string> = {};
  readonly credentials: McpCredentialsService;
  readonly app = new Hono<AppEnv>();
  /** The body of every answer of the routes. */
  readonly answers: string[] = [];

  /** `before`: what another version left in the database. */
  constructor(before: DbSchema = []) {
    this.db = openDatabase(":memory:", [AUTH_SCHEMA, PROJECTS_SCHEMA, before, MCP_SCHEMA]);
    this.repo = new McpCredentialsRepo(this.db);
    this.credentials = this.generation();
    this.db.exec(
      "INSERT INTO users (user_id, password_hash, is_admin, created_at) VALUES ('owner', 'h', 0, 'x');" +
        "INSERT INTO projects (project_id, owner_user_id, created_at) VALUES ('p1', 'owner', 'x');",
    );
    const signIn = new McpSignInService({
      ...this.deps(),
      credentials: this.credentials,
      localOrigin: () => ORIGIN,
    });
    this.app.onError(handleError as never);
    const page = (...words: string[]) => words.join("\n");
    this.app.route("/api/mcp-oauth/callback", mcpOAuthCallbackRoutes({ signIn, page }));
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
      mcpOAuthRoutes({ signIn, access, config: { trustProxy: false } }),
    );
  }

  private deps() {
    return {
      repo: this.repo,
      entries: async () => readMcpEntries(this.entries, this.vault),
      clock: { now: () => new Date(this.now) },
    };
  }

  /** Another instance over the same store, as a hot update leaves one beside the other. */
  generation(): McpCredentialsService {
    return new McpCredentialsService(this.deps());
  }

  /** The sign-in as a Session holds it. */
  auth(credentials = this.credentials): McpServerAuth {
    return credentials.authFor(AGENT, readMcpEntries(this.entries, this.vault).entries[0]!);
  }

  token(): Promise<string | undefined> {
    return this.auth().token();
  }

  row() {
    return this.repo.get({ ...AGENT, server: "mail" });
  }

  async request(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
    origin = ORIGIN,
  ): Promise<Response> {
    const url = path.startsWith("http")
      ? path
      : `${origin}/api/projects/p1/agents/a1/mcp-oauth${path}`;
    const res = await this.app.request(url, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    this.answers.push(await res.clone().text());
    return res;
  }

  async start(origin = ORIGIN): Promise<McpSignInStartResponse> {
    const res = await this.request("POST", "/servers/mail/start", undefined, {}, origin);
    if (res.status !== 200) throw new Error(`start answered ${res.status}: ${await res.text()}`);
    return (await res.json()) as McpSignInStartResponse;
  }

  /** Why no sign-in starts. */
  async refusal(server = "mail"): Promise<{ code: string; message: string; details?: unknown }> {
    const res = await this.request("POST", `/servers/${server}/start`);
    return ((await res.json()) as { error: { code: string; message: string } }).error;
  }

  async poll(flowId: string): Promise<McpSignInFlowResponse> {
    return (await (await this.request("GET", `/flows/${flowId}`)).json()) as McpSignInFlowResponse;
  }

  /** The whole sign-in, approved by the person, whose browser comes back without any session. */
  async signInTo(as: { approve(url: string): string }): Promise<McpSignInFlowResponse> {
    const started = await this.start();
    await this.request("GET", as.approve(started.authorizeUrl));
    return this.poll(started.flowId);
  }

  async servers(): Promise<McpServerSignIn[]> {
    const res = await this.request("GET", "");
    return ((await res.json()) as { servers: McpServerSignIn[] }).servers;
  }

  close(): void {
    this.db.close();
  }
}
