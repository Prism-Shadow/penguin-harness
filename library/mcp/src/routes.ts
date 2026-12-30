/**
 * The MCP sign-in routes, under `/api/projects/:p/agents/:a/mcp-oauth`:
 *
 * - `GET /` - the servers that have a sign-in or ask for one
 * - `POST /servers/:server/start` - opens a sign-in
 * - `DELETE /servers/:server` - signs out
 * - `GET /flows/:flowId` - polls a sign-in, and finishes it once the browser is back
 * - `POST /flows/:flowId/paste` - finishes it with the address the browser ended on
 *
 * Members read; everything else takes the Project owner, as the vault does, and a person's sign-in
 * (`requireHuman`): a sign-in decides as whom an Agent acts, so the token its commands hold must not
 * start, finish or end one. No route returns a token.
 *
 * The callback a browser is sent back to is mounted apart, because nobody is signed in there.
 */
import { Hono, type Context } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { requireHuman } from "@prismshadow/penguin-library-auth/require-human";
import { publicOriginOf } from "@prismshadow/penguin-library-http/public-origin";
import {
  pathParam,
  readJson,
  requireString,
  requireValidId,
} from "@prismshadow/penguin-library-http/validate";
import type { McpFlowRef, McpSignIn } from "./mcp.js";
import { answerOf } from "./sign-in-service.js";
import type { McpSignInsResponse, McpSignOutResponse } from "./types.js";

export interface McpOAuthRouteDeps {
  config: { trustProxy: boolean };
  access: {
    requireProjectAccess(userId: string, projectId: string): unknown;
    requireProjectOwner(userId: string, projectId: string): unknown;
  };
  signIn: McpSignIn;
  /** The page a browser ends on; it escapes what it is given. */
  page(title: string, text: string, language: string): string;
}

export function mcpOAuthRoutes(deps: Omit<McpOAuthRouteDeps, "page">): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  /** The Agent of a write, for its Project's owner in person. */
  const owned = (c: Context<AppEnv>) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    const { userId } = c.var.user;
    deps.access.requireProjectOwner(userId, projectId);
    requireHuman(c);
    return { projectId, agentId, userId };
  };
  const flowOf = (c: Context<AppEnv>): McpFlowRef => ({
    ...owned(c),
    flowId: pathParam(c, "flowId"),
  });

  app.get("/", async (c) => {
    const projectId = requireValidId(c, "projectId");
    const agentId = requireValidId(c, "agentId");
    deps.access.requireProjectAccess(c.var.user.userId, projectId);
    const servers = await deps.signIn.list(projectId, agentId);
    return c.json({ servers } satisfies McpSignInsResponse);
  });

  app.post("/servers/:server/start", async (c) =>
    c.json(
      await deps.signIn.start({
        ...owned(c),
        server: pathParam(c, "server"),
        origin: publicOriginOf(c, deps.config.trustProxy),
      }),
    ),
  );

  app.delete("/servers/:server", (c) => {
    const { projectId, agentId } = owned(c);
    const signedOut = deps.signIn.signOut(projectId, agentId, pathParam(c, "server"));
    return c.json({ signedOut } satisfies McpSignOutResponse);
  });

  app.get("/flows/:flowId", async (c) => c.json(await deps.signIn.poll(flowOf(c))));

  app.post("/flows/:flowId/paste", async (c) => {
    const flow = flowOf(c);
    const url = requireString(await readJson(c), "url", { minLen: 1, maxLen: 16_384 }).trim();
    return c.json(await deps.signIn.paste(flow, url));
  });

  return app;
}

/** The words of the page a browser ends on, in the browser's own language. */
const PAGE_TEXTS = {
  en: {
    received: "Sign-in received",
    notCompleted: "Sign-in not completed",
    // Names what it was for: somebody who was only sent the link can see whose Agent they let in.
    purpose: (server: string, agentId: string, projectId: string) =>
      `MCP server ${server}, for the Agent ${agentId} in the Project ${projectId}. Return to PenguinHarness to see the result. You can close this tab.`,
    unknown:
      "No sign-in is waiting for this answer here. It may have expired or been used. If you started it on another computer, copy this page's whole address and paste it there.",
  },
  zh: {
    received: "已收到登录",
    notCompleted: "登录未完成",
    purpose: (server: string, agentId: string, projectId: string) =>
      `MCP Server ${server}，用于 Project ${projectId} 中的 Agent ${agentId}。请返回 PenguinHarness 查看结果。此标签页可以关闭。`,
    unknown:
      "这里没有等待此答复的登录，它可能已过期或已被使用。如果是在另一台电脑上发起的，请复制本页的完整地址，粘贴到那里。",
  },
};

/** `GET /api/mcp-oauth/callback`: deposits the answer, and nothing more (see `McpSignIn.deposit`). */
export function mcpOAuthCallbackRoutes(
  deps: Pick<McpOAuthRouteDeps, "signIn" | "page">,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();
  app.get("/", (c) => {
    // Hono serves a HEAD through the GET handler; a safe method must not spend the answer.
    if (c.req.method === "HEAD") return c.body(null, 405);
    // The address holds the code until it is redeemed: not kept, and not told to the next page.
    c.header("cache-control", "no-store");
    c.header("referrer-policy", "no-referrer");
    c.header(
      "content-security-policy",
      "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'",
    );
    const language = /^\s*zh\b/i.test(c.req.header("accept-language") ?? "") ? "zh" : "en";
    const t = PAGE_TEXTS[language];
    const answer = answerOf(new URL(c.req.url).searchParams);
    try {
      if (answer === null) throw new Error("not an answer");
      const { projectId, agentId, server } = deps.signIn.deposit(answer);
      const title = answer.code !== undefined ? t.received : t.notCompleted;
      return c.html(deps.page(title, t.purpose(server, agentId, projectId), language));
    } catch {
      return c.html(deps.page(t.notCompleted, t.unknown, language), 400);
    }
  });
  return app;
}
