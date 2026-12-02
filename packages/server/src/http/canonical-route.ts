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
 * requesting anything; {@link canonicalResourcesOf} reads the descriptors back.
 *
 * The resource name is part of the route, not a wildcard the handler shrugs at: every
 * spec mounted for a method and sub-path is registered under that one mount, and the
 * request's resource must be one of them — a name no spec registered is a 404, whatever
 * else shares the sub-path. Two modules serving different resources at the same method
 * and sub-path therefore coexist instead of one registration overwriting the other.
 *
 * Handlers read which scope a request names off the URL: `scope` is the segment after
 * `/api/scope/`, and any tail under the resource stays visible to Hono's own matching
 * (`c.req.path`).
 */
import type { Context, Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { HttpError } from "./errors.js";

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

/** One registered canonical resource, as a reader of the mounted surface sees it. */
export interface CanonicalResourceDescriptor {
  scope: string;
  resource: string;
  codec: CanonicalCodec;
  /** The sub-path the handlers answer, "" for the resource root. */
  path: string;
}

/** The canonical path a spec mounts: the root, plus the spec's sub-path. */
export function canonicalResourcePath(spec: CanonicalResourceSpec): string {
  return `${CANONICAL_RESOURCE_ROOT}${spec.path ?? ""}`;
}

/**
 * Per mounted app: one dispatch entry per method and sub-path, keyed by the resource each
 * contributing spec registered, plus the descriptors in mount order. A re-mount for a
 * method and sub-path that already has one extends its dispatch table — the Hono route
 * itself is added once, so mounting never stacks handlers.
 */
interface CanonicalMounts {
  dispatches: Map<string, Map<string, { spec: CanonicalResourceSpec; handler: CanonicalResourceHandler }>>;
  descriptors: CanonicalResourceDescriptor[];
}

const mountsOf = new WeakMap<Hono<AppEnv>, CanonicalMounts>();

/** The methods a canonical resource route may answer, as the HTTP verbs. */
const METHODS = ["get", "post", "put", "delete"] as const;

/**
 * Every canonical resource mounted on `app`, in mount order — the specs' scope, resource,
 * codec and sub-path. Inspectable so a reader of the surface can tell what the canonical
 * shape reaches and what each answer's codec is, without requesting anything.
 */
export function canonicalResourcesOf(app: Hono<AppEnv>): CanonicalResourceDescriptor[] {
  return [...(mountsOf.get(app)?.descriptors ?? [])];
}

/**
 * Mounts handlers for a canonical resource route on the app: one mount per method the
 * handlers give, under `/api/scope/:scope/res/:res` plus the spec's sub-path. Additive —
 * the routes the app already serves (a module's legacy prefixes among them) are untouched,
 * and a resource another spec registered at the same method and sub-path keeps answering:
 * the request's resource name picks its handler, and a name nothing registered is a 404.
 */
export function mountCanonicalResourceRoute(
  app: Hono<AppEnv>,
  spec: CanonicalResourceSpec,
  handlers: CanonicalResourceHandlers,
): void {
  const subPath = spec.path ?? "";
  const mounts = mountsOf.get(app) ?? { dispatches: new Map(), descriptors: [] };
  if (!mountsOf.has(app)) mountsOf.set(app, mounts);
  const path = canonicalResourcePath(spec);
  for (const method of METHODS) {
    const handler = handlers[method];
    if (handler === undefined) continue;
    const key = `${method} ${subPath}`;
    let dispatch = mounts.dispatches.get(key);
    if (dispatch === undefined) {
      dispatch = new Map();
      mounts.dispatches.set(key, dispatch);
      // Registered once per method and sub-path; later specs join the dispatch table the
      // closure reads, so a second mount is an extension, not a handler that shadows the
      // first (Hono keeps every handler a path was given, in order).
      app.on(method.toUpperCase(), path, (c) => serveCanonical(c, dispatch!));
    }
    dispatch.set(spec.resource, { spec, handler });
    mounts.descriptors.push({
      scope: spec.scope,
      resource: spec.resource,
      codec: spec.codec,
      path: subPath,
    });
  }
}

/** Serves one canonical request: the registered handler for the resource it names. */
async function serveCanonical(
  c: Context<AppEnv>,
  dispatch: Map<
    string,
    { spec: CanonicalResourceSpec; handler: CanonicalResourceHandler }
  >,
): Promise<Response> {
  const scope = c.req.param("scope") ?? "";
  const res = c.req.param("res") ?? "";
  const entry = dispatch.get(res);
  if (entry === undefined) {
    // The wildcard matches every resource name; only the ones specs registered serve
    // anything. The answer is the App's own 404 shape, not a decline: the canonical
    // prefix is a mounted route, and "no such resource" is its own answer.
    throw new HttpError(404, "not_found", `No canonical resource named "${res}".`);
  }
  return entry.handler(c, { scope, res });
}
