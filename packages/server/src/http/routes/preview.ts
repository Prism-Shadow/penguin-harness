/**
 * Workspace HTML preview served from a separate origin.
 *
 * `GET /preview/:token/*` sits outside `/api` and outside the auth middleware: the
 * preview origin never receives the session cookie, so the signed token in the path is
 * the only credential. Path-based (rather than the query-parameter `files/content`
 * endpoint) so a page's relative subresources — `app.js`, `style.css`, images — resolve
 * against the document and actually load.
 *
 * Because the boundary is now the origin itself, the response does NOT carry the CSP
 * sandbox: the page gets a normal origin with working storage and cookies, which is what
 * lets third-party embeds run. That only stays safe while the host check below holds —
 * this same process also answers on the App origin, and serving Agent-written HTML there
 * would be a same-origin XSS with full API access.
 */
import { Hono } from "hono";
import { serveFile } from "@prismshadow/penguin-library-http/static-files";
import type {
  PreviewTokenPayload,
  PreviewTokenSigner,
} from "@prismshadow/penguin-library-platform/preview-token";
import {
  hostOnly,
  requestAuthority,
  createPreviewTokenSigner,
} from "@prismshadow/penguin-library-platform/preview-token";
import { Interface, Bind, Module, Provide, Use } from "@prismshadow/penguin-core/kernel";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import type { WorkspaceFiles } from "../../mechanisms/workspace.js";

export interface PreviewDeps {
  sessionsRepo: SessionIndex;
  workspaceFiles: WorkspaceFiles;
  previewTokens: PreviewTokenSigner;
}

/** Directory-style requests resolve to index.html, matching ordinary static hosting. */
const DIRECTORY_INDEX = "index.html";

export function previewRoutes(deps: PreviewDeps) {
  const app = new Hono();

  app.get("/:token/*", async (c) => {
    const token = c.req.param("token");
    const payload = token ? deps.previewTokens.verify(token) : null;
    // A bad or expired token and a wrong host both answer 404 with no detail: this
    // endpoint is unauthenticated, so it should not confirm what exists.
    if (!payload) return c.text("Not found", 404);

    // The host binding is the load-bearing check — see the file header.
    const authority = requestAuthority(c.req.url, c.req.header("host"));
    if (hostOnly(authority).toLowerCase() !== payload.host.toLowerCase()) {
      return c.text("Not found", 404);
    }

    const row = deps.sessionsRepo.findById(payload.sessionId);
    if (!row) return c.text("Not found", 404);

    // Everything after `/preview/<token>/` is the Workspace-relative path; the service
    // re-resolves it against the Workspace and rejects `..` and symlink escapes.
    const prefix = `/preview/${token}/`;
    const raw = c.req.path.startsWith(prefix) ? c.req.path.slice(prefix.length) : "";
    let rel: string;
    try {
      rel = decodeURIComponent(raw);
    } catch {
      return c.text("Not found", 404);
    }
    if (rel === "" || rel.endsWith("/")) rel += DIRECTORY_INDEX;

    let stat;
    try {
      stat = await deps.workspaceFiles.statRead(row.workspace, rel);
    } catch {
      return c.text("Not found", 404);
    }
    return serveFile(c, stat.resolvedPath, {
      headers: {
        "Content-Type": stat.contentType,
        "X-Content-Type-Options": "nosniff",
        // Without this, third-party requests made by the page leak the token-bearing
        // URL through Referer — a risk that only exists because this origin exists to
        // let third-party embeds run.
        "Referrer-Policy": "no-referrer",
        // Previews are per-token and short-lived; never let a shared cache keep them.
        "Cache-Control": "no-store",
      },
    });
  });

  return app;
}

@Interface()
export abstract class PreviewTokens {
  abstract sign(payload: PreviewTokenPayload): string;
  abstract verify(token: string): PreviewTokenPayload | null;
}

@Module({
  contributes: {
    "HttpModule.routes": [
      {
        id: "workspace.preview",
        prefix: "/preview",
        auth: "none",
        order: 900,
      },
    ],
  },
})
export class PreviewModule {
  @Use() private readonly workspaceFiles!: WorkspaceFiles;
  @Use() private readonly sessionsRepo!: SessionIndex;
  @Provide() previewTokens!: PreviewTokens;
  @Bind("workspace.preview") previewRoutes!: ReturnType<typeof previewRoutes>;
  setup() {
    const previewTokens = createPreviewTokenSigner();
    this.previewTokens = previewTokens;
    this.previewRoutes = previewRoutes({
      previewTokens,
      sessionsRepo: this.sessionsRepo,
      workspaceFiles: this.workspaceFiles,
    });
  }
}
