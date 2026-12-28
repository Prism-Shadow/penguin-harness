/**
 * The MCP sign-in routes, under `/api/projects/:p/agents/:a/mcp-oauth`:
 *
 * - `GET /` - every http / sse entry and where it stands (`?check=1` asks servers nothing is known about)
 * - `POST /servers/:server/start` - opens a sign-in
 * - `DELETE /servers/:server` - signs out
 * - `GET /flows/:flowId` - polls a sign-in, and finishes it once the browser is back
 * - `POST /flows/:flowId/paste` - finishes it with the address the browser ended on
 *
 * Members read; everything else takes the Project owner, as the vault does, and a person's sign-in
 * (`requireHuman`): a sign-in decides as whom an Agent acts, so the token its commands hold must not
 * start, finish or end one.
 *
 * Two more routes, mounted apart because nobody is signed in there: the callback a browser is sent
 * back to, and this installation's public client document. No route returns a token.
 */
import { Hono, type Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { requireHuman } from "@prismshadow/penguin-library-auth/require-human";
import { isHttpError } from "@prismshadow/penguin-library-http/errors";
import { publicOriginOf } from "@prismshadow/penguin-library-http/public-origin";
import {
  badRequest,
  pathParam,
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { McpFlowRef, McpSignIn } from "./mcp.js";
import { answerOf } from "./sign-in-service.js";
import type {
  McpSignInFlowResponse,
  McpSignInMode,
  McpSignInsResponse,
  McpSignInStartResponse,
  McpSignOutResponse,
} from "./types.js";

export interface McpOAuthRouteDeps {
  config: { trustProxy: boolean };
  access: {
    requireProjectAccess(userId: string, projectId: string): unknown;
    requireProjectOwner(userId: string, projectId: string): unknown;
  };
  signIn: McpSignIn;
}

function parseMode(value: unknown): McpSignInMode {
  if (value === undefined) return "callback";
  if (value !== "callback" && value !== "manual") {
    throw badRequest('mode must be "callback" or "manual".');
  }
  return value;
}

export function mcpOAuthRoutes(deps: McpOAuthRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** The Agent of a write, for its Project's owner in person. */
  const owned = (c: Context<AppEnv>) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectOwner(c.var.user.userId, projectId);
    requireHuman(c);
    return { projectId, agentId };
  };
  const flowOf = (c: Context<AppEnv>): McpFlowRef => ({
    ...owned(c),
    userId: c.var.user.userId,
    flowId: pathParam(c, "flowId"),
  });

  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const servers = await deps.signIn.list(projectId, agentId, c.req.query("check") === "1");
    return c.json({ servers } satisfies McpSignInsResponse);
  });

  app.post("/servers/:server/start", async (c) => {
    const agent = owned(c);
    const body = await readJson(c);
    const started = await deps.signIn.start({
      ...agent,
      server: pathParam(c, "server"),
      userId: c.var.user.userId,
      mode: parseMode(body.mode),
      origin: publicOriginOf(c, deps.config.trustProxy),
    });
    return c.json(started satisfies McpSignInStartResponse);
  });

  app.delete("/servers/:server", (c) => {
    const { projectId, agentId } = owned(c);
    const signedOut = deps.signIn.signOut(projectId, agentId, pathParam(c, "server"));
    return c.json({ signedOut } satisfies McpSignOutResponse);
  });

  app.get("/flows/:flowId", async (c) =>
    c.json((await deps.signIn.poll(flowOf(c))) satisfies McpSignInFlowResponse),
  );

  app.post("/flows/:flowId/paste", async (c) => {
    const flow = flowOf(c);
    const url = requireString(await readJson(c), "url", { minLen: 1, maxLen: 16_384 }).trim();
    return c.json((await deps.signIn.paste(flow, url)) satisfies McpSignInFlowResponse);
  });

  return app;
}

/**
 * The page a browser ends on, in a tab of its own: it loads nothing, runs nothing and may be framed
 * by nobody. It names what the sign-in was for, so that somebody who was only sent the link can see
 * whose Agent they let in.
 */
function page(title: string, lines: string[]): string {
  const esc = (s: string) =>
    s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
:root { color-scheme: light dark; }
body {
  margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
  font: 15px/1.6 system-ui, -apple-system, "Segoe UI", sans-serif;
  background: #f9fafb; color: #111827;
}
main { max-width: 30rem; padding: 2rem; text-align: center; overflow-wrap: anywhere; }
h1 { margin: 0 0 0.5rem; font-size: 1.125rem; font-weight: 600; }
p { margin: 0 0 0.5rem; color: #4b5563; }
@media (prefers-color-scheme: dark) {
  body { background: #0d0d0d; color: #f3f4f6; }
  p { color: #9ca3af; }
}
</style>
</head>
<body><main><h1>${esc(title)}</h1>${lines.map((l) => `<p>${esc(l)}</p>`).join("")}</main></body>
</html>
`;
}

/** `GET /api/mcp-oauth/callback[/:tag]`: deposits the answer, and nothing more (see `McpSignIn.deposit`). */
export function mcpOAuthCallbackRoutes(deps: Pick<McpOAuthRouteDeps, "signIn">): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  const receive = (c: Context<AppEnv>, tag: string | undefined) => {
    // Hono serves a HEAD through the GET handler; a safe method must not spend the answer.
    if (c.req.method === "HEAD") return c.body(null, 405);
    // The address holds the code until it is redeemed: not kept, and not told to the next page.
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    c.header(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    const answer = answerOf(new URL(c.req.url).searchParams);
    if (answer === null) {
      return c.html(
        page("Sign-in failed", [
          "This address is incomplete. Return to PenguinHarness and start a new sign-in.",
        ]),
        400,
      );
    }
    try {
      const { projectId, agentId, server } = deps.signIn.deposit({
        ...answer,
        ...(tag !== undefined ? { tag } : {}),
      });
      return c.html(
        page(answer.code !== undefined ? "Sign-in received" : "Sign-in not completed", [
          `MCP server ${server}, for the Agent ${agentId} in the Project ${projectId}.`,
          "Return to PenguinHarness to see the result. You can close this tab.",
        ]),
      );
    } catch (err) {
      return c.html(
        page("Sign-in failed", [
          isHttpError(err) ? err.message : "Something went wrong. Start a new sign-in.",
          "Did you start it on another computer? Copy this page's whole address and paste it there.",
        ]),
        400,
      );
    }
  };
  app.get("/", (c) => receive(c, undefined));
  app.get("/:tag", (c) => receive(c, c.req.param("tag")));
  return app;
}

/** `GET /api/mcp-oauth/client.json`: how this installation describes itself to authorization servers. */
export function mcpClientDocumentRoutes(
  deps: Pick<McpOAuthRouteDeps, "config" | "signIn">,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get("/", (c) => {
    c.header("cache-control", "public, max-age=3600");
    return c.json(deps.signIn.clientDocument(publicOriginOf(c, deps.config.trustProxy)));
  });
  return app;
}
