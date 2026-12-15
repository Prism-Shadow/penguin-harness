/**
 * Error→Project attribution, shared by the runtime shell's onError (app.ts) and the
 * business app's (app.ts). A leaf module so the platform bundle can import
 * it without dragging the runtime shell into its graph.
 */
/**
 * The request surface attribution reads: the `:projectId` path param and the authenticated
 * user's id (absent when the error fires before authMiddleware populates `c.var.user`).
 * Structural so this leaf stays independent of `AppEnv` and `@prismshadow/penguin-library-auth`.
 */
export interface AttributionRequestContext {
  req: { param(name: "projectId"): string | undefined };
  get(key: "user"): { readonly userId: string } | undefined;
}

/**
 * The one question attribution asks of Project access. A structural port rather than the
 * Project package's `Access` mechanism: importing that interface here would make this
 * package depend on `@prismshadow/penguin-library-project`, which itself depends on the
 * model package, which (this PR) depends on this one — a manifest cycle. The server
 * supplies its `ProjectAccess` instance; every caller holds an `Access`, which satisfies
 * this shape.
 */
interface ProjectAccessProbe {
  canAccess(userId: string, projectId: string): boolean;
}

/**
 * The Project an error is attributed to: only
 * attributed when the URL has a `:projectId` **and** the requester genuinely has
 * access to that Project; otherwise recorded as unattributed (`project_id IS
 * NULL`, visible only to admins).
 *
 * onError also has to handle requests that **haven't passed permission checks
 * yet** — a 401 from being logged out, a 404 from not being a member, both get
 * recorded here. Attributing directly from the URL parameter would let anyone
 * (not necessarily a member of that Project, or even logged in) pick a projectId
 * and hammer it repeatedly to pollute another user's Project with error stats.
 * Traces that can't be attributed simply fall into the admin view (unattributed
 * errors are only visible to admins by design anyway), which is exactly where
 * unauthorized probing belongs.
 *
 * Two defenses here, because this code runs on the error-handling path:
 * - `c.var.user`'s static type is non-null, but authMiddleware never sets it
 *   **before** throwing the 401 when logged out, so at runtime it may actually be
 *   undefined — it can only be read safely, never destructured directly.
 * - Exceptions are swallowed entirely: throwing here would break onError itself
 *   (possibly recursively); any judgment failure falls back to unattributed.
 */
export function attributedProjectId(
  c: AttributionRequestContext,
  deps: { access: ProjectAccessProbe },
): string | undefined {
  try {
    const projectId = c.req.param("projectId");
    if (projectId === undefined) return undefined;
    const user = c.get("user");
    if (user === undefined) return undefined;
    return deps.access.canAccess(user.userId, projectId) ? projectId : undefined;
  } catch {
    return undefined;
  }
}
