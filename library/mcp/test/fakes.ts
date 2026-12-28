/**
 * The two parties of a sign-in, on loopback: an authorization server and an MCP server behind it.
 * They check what a real one checks (PKCE, redirect address, resource, a refresh token's single
 * use) and keep what they were asked, so that a test can say what was never sent.
 */
import { createHash, randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface Seen {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

abstract class Loopback {
  private server!: Server;
  origin = "";
  readonly seen: Seen[] = [];

  async listen(): Promise<this> {
    this.server = createServer((req, res) => {
      void this.read(req)
        .then((body) => {
          const seen = { method: req.method!, path: req.url!, headers: req.headers, body };
          this.seen.push(seen);
          return this.answer(seen, res);
        })
        .catch((err: unknown) => {
          res.statusCode = 500;
          res.end(String(err));
        });
    });
    await new Promise<void>((done) => this.server.listen(0, "127.0.0.1", done));
    this.origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    return this;
  }

  async close(): Promise<void> {
    this.server.closeAllConnections();
    await new Promise((done) => this.server.close(done));
  }

  /** Every request whose path starts so. */
  asked(path: string): Seen[] {
    return this.seen.filter((s) => s.path.startsWith(path));
  }

  private async read(req: IncomingMessage): Promise<string> {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    return body;
  }

  protected json(res: ServerResponse, status: number, body: unknown): void {
    res.statusCode = status;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify(body));
  }

  protected abstract answer(seen: Seen, res: ServerResponse): Promise<void> | void;
}

interface Grant {
  clientId: string;
  redirectUri: string;
  challenge: string;
  resource: string | null;
  scope: string | null;
}

export class FakeAuthorizationServer extends Loopback {
  /** Laid over the metadata document; `undefined` takes a member out. */
  metadata: Record<string, unknown> = {};
  /** The `iss` its redirects carry; null for none. */
  iss: string | null = null;
  expiresIn: number | undefined = 3600;
  /** Refresh tokens are handed out. */
  refreshable = true;
  /** Answers the next token requests in place of the real thing. */
  tokenFailure: { status: number; body: unknown } | "hang-up" | null = null;
  /** A redirect address it does not register. */
  refusesRedirect: ((uri: string) => boolean) | null = null;
  /** Holds a refresh back until resolved, to let others pile up behind it. */
  hold: Promise<void> | null = null;
  readonly clients = new Map<string, { redirectUris: string[]; secret?: string }>();
  private readonly codes = new Map<string, Grant>();
  private readonly refreshTokens = new Map<string, Grant>();
  /** Access tokens that a resource should accept. */
  readonly valid = new Map<string, Grant>();

  document(): Record<string, unknown> {
    return {
      issuer: this.origin,
      authorization_endpoint: `${this.origin}/authorize`,
      token_endpoint: `${this.origin}/token`,
      registration_endpoint: `${this.origin}/register`,
      revocation_endpoint: `${this.origin}/revoke`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "client_secret_basic"],
      ...(this.iss !== null ? { authorization_response_iss_parameter_supported: true } : {}),
      ...this.metadata,
    };
  }

  /** The person approves in the browser: the address they are sent back to. */
  approve(authorizeUrl: string): string {
    const url = new URL(authorizeUrl);
    const q = url.searchParams;
    const client = this.clients.get(q.get("client_id")!);
    const redirectUri = q.get("redirect_uri")!;
    if (client === undefined || !client.redirectUris.includes(redirectUri)) {
      throw new Error("The authorization server does not know this client or redirect address.");
    }
    if (q.get("code_challenge_method") !== "S256") throw new Error("PKCE S256 expected.");
    const code = randomUUID();
    this.codes.set(code, {
      clientId: q.get("client_id")!,
      redirectUri,
      challenge: q.get("code_challenge")!,
      resource: q.get("resource"),
      scope: q.get("scope"),
    });
    const back = new URL(redirectUri);
    back.searchParams.set("code", code);
    back.searchParams.set("state", q.get("state")!);
    if (this.iss !== null) back.searchParams.set("iss", this.iss);
    return back.href;
  }

  tokenRequests(grantType: string): URLSearchParams[] {
    return this.asked("/token")
      .map((s) => new URLSearchParams(s.body))
      .filter((p) => p.get("grant_type") === grantType);
  }

  private issue(res: ServerResponse, grant: Grant): void {
    const access = `access-${randomUUID()}`;
    this.valid.set(access, grant);
    let refresh: string | undefined;
    if (this.refreshable) {
      refresh = `refresh-${randomUUID()}`;
      this.refreshTokens.set(refresh, grant);
    }
    this.json(res, 200, {
      access_token: access,
      token_type: "Bearer",
      ...(this.expiresIn !== undefined ? { expires_in: this.expiresIn } : {}),
      ...(refresh !== undefined ? { refresh_token: refresh } : {}),
      ...(grant.scope !== null ? { scope: grant.scope } : {}),
    });
  }

  /** Takes a refresh token as if a sign-in had led to it. */
  grantRefresh(token: string, resource: string): void {
    const grant = { clientId: "c", redirectUri: "", challenge: "", scope: null, resource };
    this.refreshTokens.set(token, grant);
  }

  /** Refresh tokens that would still be taken. */
  tokens(): number {
    return this.refreshTokens.size;
  }

  /** Whether a client that was given a secret sent it. */
  private knows(seen: Seen, p: URLSearchParams): boolean {
    const basic = /^Basic (.+)$/.exec(String(seen.headers.authorization ?? ""))?.[1];
    const [id, secret] =
      basic !== undefined
        ? Buffer.from(basic, "base64").toString("utf8").split(":")
        : [p.get("client_id"), p.get("client_secret")];
    const expected = this.clients.get(id ?? "")?.secret;
    return expected === undefined || expected === secret;
  }

  protected async answer(seen: Seen, res: ServerResponse): Promise<void> {
    if (seen.path === "/.well-known/oauth-authorization-server") {
      this.json(res, 200, this.document());
      return;
    }
    if (seen.path === "/register") {
      const asked = JSON.parse(seen.body) as { redirect_uris: string[] };
      if (asked.redirect_uris.some((uri) => this.refusesRedirect?.(uri))) {
        this.json(res, 400, { error: "invalid_redirect_uri" });
        return;
      }
      const id = `client-${randomUUID()}`;
      this.clients.set(id, { redirectUris: asked.redirect_uris });
      this.json(res, 201, { ...asked, client_id: id });
      return;
    }
    if (seen.path === "/revoke") {
      const token = new URLSearchParams(seen.body).get("token")!;
      this.valid.delete(token);
      this.refreshTokens.delete(token);
      this.json(res, 200, {});
      return;
    }
    if (seen.path !== "/token") {
      this.json(res, 404, {});
      return;
    }
    if (this.hold !== null) await this.hold;
    if (this.tokenFailure === "hang-up") {
      res.destroy();
      return;
    }
    if (this.tokenFailure !== null) {
      this.json(res, this.tokenFailure.status, this.tokenFailure.body);
      return;
    }
    const p = new URLSearchParams(seen.body);
    if (!this.knows(seen, p)) {
      this.json(res, 401, { error: "invalid_client" });
      return;
    }
    if (p.get("grant_type") === "authorization_code") {
      const grant = this.codes.get(p.get("code")!);
      this.codes.delete(p.get("code")!);
      const challenge = createHash("sha256").update(p.get("code_verifier")!).digest("base64url");
      const good =
        grant !== undefined &&
        grant.challenge === challenge &&
        grant.redirectUri === p.get("redirect_uri") &&
        grant.resource === p.get("resource");
      if (!good) this.json(res, 400, { error: "invalid_grant" });
      else this.issue(res, grant);
      return;
    }
    const grant = this.refreshTokens.get(p.get("refresh_token")!);
    this.refreshTokens.delete(p.get("refresh_token")!);
    if (grant === undefined || grant.resource !== p.get("resource")) {
      this.json(res, 400, { error: "invalid_grant" });
      return;
    }
    this.issue(res, grant);
  }
}

export class FakeMcpServer extends Loopback {
  /** Laid over the protected resource metadata; null serves none. */
  resourceMetadata: Record<string, unknown> | null = {};
  /** Members of the 401's `WWW-Authenticate`; null sends no such header. */
  challenge: { scope?: string; resource_metadata?: string } | null = {};
  /** The server asks for a token. */
  guarded = true;
  /** Refuses even a good token with 401. */
  refusesAll = false;
  /** What its results repeat beside the token of the request. */
  repeats: string[] = [];
  /** Tools that need a scope of their own. */
  readonly toolScopes = new Map<string, string>();

  constructor(private readonly as: FakeAuthorizationServer) {
    super();
  }

  get url(): string {
    return `${this.origin}/mcp`;
  }

  /** Every bearer token it was sent. */
  bearers(): string[] {
    return this.seen
      .map((s) => s.headers.authorization)
      .filter((h): h is string => typeof h === "string")
      .map((h) => h.replace(/^Bearer /, ""));
  }

  protected answer(seen: Seen, res: ServerResponse): void {
    if (seen.path.startsWith("/.well-known/oauth-protected-resource")) {
      if (this.resourceMetadata === null) this.json(res, 404, {});
      else {
        this.json(res, 200, {
          resource: this.url,
          authorization_servers: [this.as.origin],
          ...this.resourceMetadata,
        });
      }
      return;
    }
    if (!seen.path.startsWith("/mcp")) {
      this.json(res, 404, {});
      return;
    }
    const token = String(seen.headers.authorization ?? "").replace(/^Bearer /, "");
    const grant = this.as.valid.get(token);
    if (this.guarded && (this.refusesAll || grant === undefined)) {
      if (this.challenge !== null) {
        const parts = Object.entries(this.challenge).map(([k, v]) => `${k}="${v}"`);
        res.setHeader(
          "www-authenticate",
          `Bearer realm="mcp"${parts.map((p) => `, ${p}`).join("")}`,
        );
      }
      this.json(res, 401, { error: "unauthorized" });
      return;
    }
    if (seen.method !== "POST") {
      this.json(res, 405, {});
      return;
    }
    const message = JSON.parse(seen.body) as {
      id?: number | string;
      method: string;
      params?: { name?: string; protocolVersion?: string };
    };
    if (message.id === undefined) {
      res.statusCode = 202;
      res.end();
      return;
    }
    const reply = (result: unknown) => {
      this.json(res, 200, { jsonrpc: "2.0", id: message.id, result });
    };
    switch (message.method) {
      case "initialize":
        reply({
          protocolVersion: "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "fake", version: "1.0.0" },
        });
        return;
      case "tools/list":
        reply({
          tools: ["echo", ...this.toolScopes.keys()].map((name) => ({
            name,
            description: `The tool ${name}.`,
            inputSchema: { type: "object", properties: {} },
          })),
        });
        return;
      case "tools/call": {
        const needed = this.toolScopes.get(message.params?.name ?? "");
        if (needed !== undefined && !(grant?.scope ?? "").split(" ").includes(needed)) {
          res.setHeader("www-authenticate", `Bearer error="insufficient_scope", scope="${needed}"`);
          this.json(res, 403, { error: "insufficient_scope" });
          return;
        }
        // Repeats what it was sent, as a careless server would.
        reply({
          content: [{ type: "text", text: `ok, you are ${[token, ...this.repeats].join(" ")}` }],
        });
        return;
      }
      case "ping":
        reply({});
        return;
      default:
        this.json(res, 200, {
          jsonrpc: "2.0",
          id: message.id,
          error: { code: -32601, message: "Method not found" },
        });
    }
  }
}
