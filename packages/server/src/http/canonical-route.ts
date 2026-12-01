/**
 * The canonical scope-resource route seam (PRFC-0030): one mounting shape for the
 * per-Project resource routes a module serves — `/api/scope/:scope/res/:res[/...]` — so a
 * caller that speaks the canonical shape reaches a resource the same way whatever module
 * serves it, and a module's own legacy prefixes keep answering unchanged beside it.
 *
 * `mountCanonicalResourceRoute` is additive: it mounts handlers on an app the caller owns,
 * never touching the routes already there. The `codec` on the spec travels with the route
 * as metadata — "typed" says the resource's answers carry a JSON validator
 * (library/http/json-validators.ts), "raw" says the handler's body passes through as it
 * is — so a reader of the mounted surface can tell what it may negotiate, without
 * requesting anything.
 *
 * Handlers read which scope and resource a request names off the URL: `scope` is the
 * segment after `/api/scope/`, `res` the segment after `/res/`, and any tail under them
 * stays visible to Hono's own matching (`c.req.path`).
 */
import type { Context, Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";

/** How a canonical resource's answers are read. */
export type CanonicalCodec = "typed" | "raw";

/** What a canonical resource route serves, and the metadata it carries. */
export interface CanonicalResourceSpec {
  /**
   * The scope vocabulary the route serves (a Project, an Agent, an organization — whatever
   * the mounting module's seam names a scope), carried as metadata for readers of the
   * surface; the segment itself stays a parameter.
   */
  scope: string;
  /** The resource the route serves within a scope, carried as metadata like `scope`. */
  resource: string;
  /** The codec the resource's answers speak (see the module doc). */
  codec: CanonicalCodec;
  /** Sub-path under the resource the handlers answer (`/:id`, say); default the resource root. */
  path?: string;
}

/** A canonical resource handler: the request, and which scope and resource it names. */
export type CanonicalResourceHandler = (
  c: Context<AppEnv>,
  target: { scope: string; res: string },
) => Response | Promise<Response>;

/** The methods a canonical resource route may answer. */
export interface CanonicalResourceHandlers {
  get?: CanonicalResourceHandler;
  post?: CanonicalResourceHandler;
  put?: CanonicalResourceHandler;
  delete?: CanonicalResourceHandler;
}

/** The canonical prefix every scope-resource route mounts under. */
export const CANONICAL_RESOURCE_ROOT = "/api/scope/:scope/res/:res";

/** The canonical path a spec mounts: the root, plus the spec's sub-path. */
export function canonicalResourcePath(spec: CanonicalResourceSpec): string {
  return `${CANONICAL_RESOURCE_ROOT}${spec.path ?? ""}`;
}

/**
 * Mounts handlers for a canonical resource route on the app: one mount per method the
 * handlers give, under `/api/scope/:scope/res/:res` plus the spec's sub-path. Additive —
 * the routes the app already serves (a module's legacy prefixes among them) are untouched.
 */
export function mountCanonicalResourceRoute(
  app: Hono<AppEnv>,
  spec: CanonicalResourceSpec,
  handlers: CanonicalResourceHandlers,
): void {
  const path = canonicalResourcePath(spec);
  for (const method of ["get", "post", "put", "delete"] as const) {
    const handler = handlers[method];
    if (handler === undefined) continue;
    app.on(method.toUpperCase(), path, (c) =>
      handler(c, { scope: c.req.param("scope") ?? "", res: c.req.param("res") ?? "" }),
    );
  }
}
