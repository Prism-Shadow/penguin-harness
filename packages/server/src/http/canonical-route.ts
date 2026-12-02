/**
 * The canonical scope-resource route seam (PRFC-0030): one mounting shape for the
 * per-Project resource routes a module serves — `/api/scope/:scope/res/<resource>[/…]` — so
 * a caller that speaks the canonical shape reaches a resource the same way whatever module
 * serves it, and a module's own legacy prefixes keep answering unchanged beside it.
 *
 * `mountCanonicalResourceRoute` is additive: it mounts handlers on an app the caller owns,
 * never touching the routes already there. The resource name is part of the registered
 * path, literally: two modules serving different resources at the same method and sub-path
 * register two distinct routes that coexist, whatever order their groups mount in — there
 * is no wildcard to shadow a sibling group's registrations. The `codec` on the spec
 * travels with the route as metadata — "typed" says the resource's answers carry a JSON
 * validator (library/http/json-validators.ts), "raw" says the handler's body passes
 * through as it is — so a reader of the mounted surface can tell what it may negotiate,
 * without requesting anything; {@link canonicalResourcesOf} reads the descriptors back.
 *
 * Handlers read which scope a request names off the URL: `scope` is the segment after
 * `/api/scope/`, and any tail under the resource stays visible to Hono's own matching
 * (`c.req.path`).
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
  /** The resource the route serves within a scope, registered as its own literal segment. */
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

/** The canonical prefix every scope-resource route mounts under: the resource is appended, literally. */
export const CANONICAL_RESOURCE_ROOT = "/api/scope/:scope/res";

/** One registered canonical resource, as a reader of the mounted surface sees it. */
export interface CanonicalResourceDescriptor {
  scope: string;
  resource: string;
  codec: CanonicalCodec;
  /** The sub-path the handlers answer, "" for the resource root. */
  path: string;
}

/** The canonical path a spec registers: the root, the resource's own segment, the sub-path. */
export function canonicalResourcePath(spec: CanonicalResourceSpec): string {
  return `${CANONICAL_RESOURCE_ROOT}/${spec.resource}${spec.path ?? ""}`;
}

/** Per mounted app: the descriptors in mount order, readable back by {@link canonicalResourcesOf}. */
interface CanonicalMounts {
  descriptors: CanonicalResourceDescriptor[];
}

const mountsOf = new WeakMap<Hono<AppEnv>, CanonicalMounts>();

/** The methods a canonical resource route may answer, as the HTTP verbs. */
const METHODS = ["get", "post", "put", "delete"] as const;

/**
 * Every canonical resource mounted on `app`, in mount order — the specs' scope, resource,
 * codec and sub-path, one entry per registered method. Inspectable so a reader of the
 * surface can tell what the canonical shape reaches and what each answer's codec is,
 * without requesting anything.
 */
export function canonicalResourcesOf(app: Hono<AppEnv>): CanonicalResourceDescriptor[] {
  return [...(mountsOf.get(app)?.descriptors ?? [])];
}

/**
 * Mounts handlers for a canonical resource route on the app: one literal route per method
 * the handlers give, under `/api/scope/:scope/res/<resource>` plus the spec's sub-path.
 * Additive — the routes the app already serves (a module's legacy prefixes among them) are
 * untouched, and a resource another group registered at the same method and sub-path keeps
 * answering: the two are different literal paths, and neither can shadow the other.
 */
export function mountCanonicalResourceRoute(
  app: Hono<AppEnv>,
  spec: CanonicalResourceSpec,
  handlers: CanonicalResourceHandlers,
): void {
  const mounts = mountsOf.get(app) ?? { descriptors: [] };
  if (!mountsOf.has(app)) mountsOf.set(app, mounts);
  const path = canonicalResourcePath(spec);
  for (const method of METHODS) {
    const handler = handlers[method];
    if (handler === undefined) continue;
    app.on(method.toUpperCase(), path, (c) =>
      handler(c, { scope: c.req.param("scope") ?? "", res: spec.resource }),
    );
    mounts.descriptors.push({
      scope: spec.scope,
      resource: spec.resource,
      codec: spec.codec,
      path: spec.path ?? "",
    });
  }
}
