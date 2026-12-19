/**
 * The agent browser's HTTP API, mounted at /api/builtin-browser behind the cookie gate:
 *
 *   GET    /status                     the caller's backend: availability, tabs, active tab, and
 *                                      every backend offered to them (never 503)
 *   GET    /backend                    the caller's backend and the ones they may choose
 *   PUT    /backend                    choose one: {backend}; 409 action_in_flight while an agent acts
 *   GET    /user-input                 the caller's "Let me use the browser while the Agent drives"
 *   PUT    /user-input                 set it: {allowWhileDriving}; the person's own (403 for the token)
 *   PUT    /links                      where the caller's link clicks open: {links: builtin | system}
 *   GET    /tabs                       tabs and the active one
 *   POST   /tabs                       open a tab (built-in: a window creates it and claims it;
 *                                      chrome: the extension creates it); with no address it
 *                                      opens the homepage, or a blank page; `userPage` marks a
 *                                      link the user opened from the conversation (tabs.ts)
 *   POST   /tabs/claim                 a window names the tab it created for a request (built-in)
 *   POST   /tabs/on-screen             a window names the tab it shows now, or none (built-in)
 *   POST   /tabs/:tab/activate         focus a tab (the user) or switch to it (the agent)
 *   DELETE /tabs/:tab                  close a tab
 *   POST   /tabs/:tab/control          {to: "user" | "agent"}: take control of the tab's turn lease
 *                                      from the agent, or hand it back; the person's own (403 for
 *                                      the token); 409 not_driven when no agent holds the tab
 *   POST   /tabs/:tab/navigate|scan|exec|click|type|wait|screenshot|cdp   the agent's actions; click,
 *                                      type and wait name their element as {selector, index?},
 *                                      {ref} (a scan's `@12`) or, for click, {x, y} (target.ts);
 *                                      scan reads the viewport, the whole page with {full: true},
 *                                      or one element's subtree with {within: selector | "@12"}
 *   POST   /tabs/:tab/viewport         the page size: {width, height, scale?} fixes it, {fit: true}
 *                                      fits the panel again, {} reads it (viewport.ts); the
 *                                      user's from the panel, or an agent's
 *   GET    /import/sources             system browser profiles that can be imported, and the
 *                                      caller's connected Chrome extension (built-in)
 *   POST   /import                     import cookies and / or history from one (built-in); through
 *                                      the extension, once the user allows it in Chrome
 *   GET    /settings                   the browser's settings (its homepage); admins
 *   PUT    /settings                   replace them: {homepage: address | null}; admins
 *   GET    /history?q=&limit=          search the history (built-in)
 *   GET    /site-icons/:site           a start page site's own icon, as the image itself; 404
 *                                      `no_icon` when none can be had (site-icons.ts); admins
 *   DELETE /history                    forget it (built-in)
 *   POST   /clear-data                 clear the browser's cookies, cache or site storage (built-in)
 *   POST   /extension/pairings         a one-time pairing code for the signed-in user
 *   GET    /extension                  the caller's paired Chromes, the connected one, the switch
 *   DELETE /extension/:id              revoke one (its socket is closed 4003)
 *
 * And, outside the gate (extensionPairRoutes): POST /extension/pair, the extension trading a
 * code for its token. The WebSocket at /extension/ws is extension-ws.ts.
 *
 * `:tab` is a tab id or `active`. Who a call acts for is the signed-in user, except an agent's:
 * the admin API token with a `sessionId` (in the JSON body, or the query for a GET or DELETE)
 * acts for the human driving that session (runtime/session-drivers.ts), whose Chrome it is.
 * The built-in browser and its import, history and data are admins' (403 `admin_required`); on
 * chrome those answer 405 `not_supported`. Choosing a backend and minting a pairing code are the
 * signed-in person's own gestures, and so are the "Let me use the browser while the Agent drives"
 * setting and taking or handing back control: the API token gets 403 `human_required`
 * (requireHuman, from the plugin face), so an agent can neither unblock itself nor lock the user
 * out. While the user holds control, the agent's commands in that Session answer 409
 * `user_in_control`. An unavailable browser answers 503 `browser_unavailable` with a `reason`
 * beside the code.
 */
import type { Context } from "hono";
import type {
  BrowserBackend,
  BrowserBackendResponse,
  BrowserExtensionPairingResponse,
  BrowserExtensionPairResponse,
  BrowserExtensionsResponse,
  BrowserLinks,
  BrowserLinksResponse,
  BrowserUserInputResponse,
  BuiltinBrowserHistoryResponse,
  BuiltinBrowserLease,
  BuiltinBrowserImportResult,
  BuiltinBrowserImportSourcesResponse,
  BuiltinBrowserScreenshot,
  BuiltinBrowserSettings,
  BuiltinBrowserStatus,
  BuiltinBrowserTab,
  BuiltinBrowserViewportResult,
} from "@prismshadow/penguin-server/api";
import {
  HttpError,
  badRequest,
  errorBody,
  closeSessionResources,
  countSessionResources,
  type AppEnv,
  type RouteMount,
  type SessionResourceAccess,
  publicOriginOf,
  requireHuman,
} from "@prismshadow/penguin-server/plugin";
import { isPenguinExtensionOrigin } from "./extension-origin.js";
import type { ExtensionPairing } from "./extension-pairing.js";
import { BrowserUnavailableError } from "./service.js";
import type { Actor, BuiltinBrowser } from "./service.js";
import { SCALE_MAX, SCALE_MIN, VIEWPORT_MAX, VIEWPORT_MIN } from "./viewport.js";
import type { ViewportRequest } from "./viewport.js";
import { targetFrom } from "./target.js";
import type { BrowserTarget } from "./target.js";
import type { WaitCondition } from "./wait.js";

type Body = Record<string, unknown>;

/** The request's JSON object; an empty body is an empty object. */
async function jsonBody(c: Context<AppEnv>): Promise<Body> {
  const text = await c.req.text();
  if (text.trim() === "") return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw badRequest("The body is not valid JSON.");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw badRequest("The body must be a JSON object.");
  }
  return parsed as Body;
}

function optString(body: Body, key: string): string | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw badRequest(`${key} must be a string.`);
  return value;
}

function requiredString(body: Body, key: string, allowEmpty = false): string {
  const value = optString(body, key);
  if (value === undefined || (!allowEmpty && value.trim() === "")) {
    throw badRequest(`${key} is required.`);
  }
  return value;
}

function optBool(body: Body, key: string): boolean | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw badRequest(`${key} must be true or false.`);
  return value;
}

function optInt(body: Body, key: string, min: number, max: number): number | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < min || value > max) {
    throw badRequest(`${key} must be an integer from ${min} to ${max}.`);
  }
  return value;
}

function optNumber(body: Body, key: string): number | undefined {
  const value = body[key];
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value))
    throw badRequest(`${key} must be a number.`);
  return value;
}

/**
 * A wait's body: an element to be visible (`selector` + `index`, or `ref`), `{text}` to be shown,
 * or `{gone: true}` with an element for it to be gone. Exactly one of the element and the text.
 */
function waitCondition(body: Body): WaitCondition {
  const target: BrowserTarget | undefined = targetFrom({
    selector: optString(body, "selector"),
    index: optInt(body, "index", 0, 100_000),
    ref: optString(body, "ref"),
  });
  const text = optString(body, "text");
  const gone = optBool(body, "gone") === true;
  const hasText = text !== undefined && text !== "";
  if ((target === undefined) === !hasText || (gone && target === undefined)) {
    throw badRequest(
      "Name what to wait for: an element (selector and index, or ref), with gone: true for it to go away, or a text.",
    );
  }
  if (target !== undefined) return { kind: gone ? "gone" : "visible", target };
  return { kind: "text", text: text! };
}

/**
 * A resize's body: `{width, height, scale?}` fixes the page size, `{fit: true}` fits the panel
 * again, and neither only reads what the page reports.
 */
function viewportRequest(body: Body): ViewportRequest {
  const width = optInt(body, "width", VIEWPORT_MIN, VIEWPORT_MAX);
  const height = optInt(body, "height", VIEWPORT_MIN, VIEWPORT_MAX);
  const scale = optNumber(body, "scale");
  const fit = optBool(body, "fit") === true;
  if (scale !== undefined && (scale < SCALE_MIN || scale > SCALE_MAX)) {
    throw badRequest(`scale must be a device pixel ratio from ${SCALE_MIN} to ${SCALE_MAX}.`);
  }
  if (fit) {
    if (width !== undefined || height !== undefined || scale !== undefined) {
      throw badRequest("fit takes no width, height or scale.");
    }
    return { kind: "fit" };
  }
  if (width === undefined && height === undefined) {
    if (scale !== undefined) throw badRequest("scale goes with a width and a height.");
    return { kind: "read" };
  }
  if (width === undefined || height === undefined) {
    throw badRequest("A page size takes both width and height.");
  }
  return { kind: "fixed", width, height, ...(scale !== undefined ? { scale } : {}) };
}

/** The session an Agent's CLI names (PENGUIN_SESSION_ID), so the window can follow its work. */
function sessionIdOf(body: Body): string | undefined {
  const id = optString(body, "sessionId");
  return id === undefined || id === "" ? undefined : id.slice(0, 200);
}

/** The same, from the query of a GET or DELETE. */
function sessionIdQuery(c: Context<AppEnv>): string | undefined {
  const id = c.req.query("sessionId");
  return id === undefined || id === "" ? undefined : id.slice(0, 200);
}

/** The dock scopes drafts to their Project until the first send creates a Session. */
function draftProject(sessionId: string): string | undefined {
  return (
    /^~project:(.+)$/.exec(sessionId)?.[1] ?? /^(.+):(?:new|draft-[^:]+)$/.exec(sessionId)?.[1]
  );
}

const STORAGES = new Set(["cookies", "cache", "storage"]);
const BACKENDS: readonly BrowserBackend[] = ["builtin", "chrome"];
const LINKS: readonly BrowserLinks[] = ["builtin", "system"];

/** What the routes need beside the browser. */
export interface BrowserRouteDeps {
  resourceAccess?: SessionResourceAccess;
  /** The human an agent's session acts for (runtime/session-drivers.ts); null when nobody is known. */
  driverOf?(sessionId: string): Actor | null;
  /** The extension pairing; absent, the server offers no chrome and the extension routes 404. */
  pairing?: ExtensionPairing;
  /** Whether the forwarded headers name the public origin (config.trustProxy). */
  trustProxy?: boolean;
  /**
   * The machine of the Project that holds `sessionId` — only `machineId` asked when it is given —
   * or null when none does: a conversation on a machine, whose pages this server holds (the
   * machine relay), is the machine's to vouch for.
   */
  sessionMachine?(projectId: string, sessionId: string, machineId?: string): Promise<string | null>;
}

const adminRequired = () =>
  new HttpError(403, "admin_required", "The built-in browser is for admins only.");

export function builtinBrowserRoutes(
  browser: BuiltinBrowser,
  deps: BrowserRouteDeps = {},
): RouteMount {
  return (app) => {
    // The reason travels beside the code; every other error goes to the App's own handler.
    app.onError((err, c) => {
      if (err instanceof BrowserUnavailableError) {
        return c.json({ error: { code: err.code, message: err.message, reason: err.reason } }, 503);
      }
      throw err;
    });

    /**
     * Who the call acts for: the signed-in user, or — for the admin API token naming a session —
     * the human driving that session, so an agent drives its own user's Chrome.
     */
    const actorOf = (c: Context<AppEnv>, sessionId: string | undefined): Actor => {
      const own = { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin };
      const agentCall = c.var.sessionVia === "token" && sessionId !== undefined;
      const actor: Actor = agentCall
        ? { ...(deps.driverOf?.(sessionId) ?? own), agent: true }
        : own;
      if (sessionId !== undefined && deps.resourceAccess) {
        const project =
          deps.resourceAccess.sessions.findById(sessionId)?.projectId ?? draftProject(sessionId);
        if (!project) throw new HttpError(404, "session_not_found", "Session is unavailable.");
        deps.resourceAccess.access.requireProjectAccess(actor.userId, project);
      }
      return actor;
    };
    /**
     * A person's call about a conversation on a machine: the machine, when the call names one or
     * names a Session this server does not hold; null when no machine of the Project holds it;
     * undefined for any other call (this server's own Sessions, drafts, the agents' token).
     */
    const machineOfCall = async (
      c: Context<AppEnv>,
      sessionId: string | undefined,
      projectId: string | undefined,
      named: string | undefined,
    ): Promise<string | null | undefined> => {
      if (c.var.sessionVia === "token" || sessionId === undefined) return undefined;
      const lookup = deps.sessionMachine;
      if (named === undefined) {
        const resources = deps.resourceAccess;
        if (resources === undefined || lookup === undefined || projectId === undefined) {
          return undefined;
        }
        if (resources.sessions.findById(sessionId) !== null) return undefined;
        if (draftProject(sessionId) !== undefined) return undefined;
      }
      // Machines are for this server's admins: a member's unknown Session stays this server's 404.
      if (!c.var.user.isAdmin) {
        if (named === undefined) return undefined;
        throw adminRequired();
      }
      if (lookup === undefined || projectId === undefined) return null;
      // Being an admin is not access to every Project: the Project must be the caller's, owned or
      // granted, as for this server's own Sessions — before any machine is asked about it.
      deps.resourceAccess?.access.requireProjectAccess(c.var.user.userId, projectId);
      return lookup(projectId, sessionId, named);
    };
    const sessionNotFound = () =>
      new HttpError(404, "session_not_found", "Session is unavailable.");
    const queryActor = (c: Context<AppEnv>) => actorOf(c, sessionIdQuery(c));
    const bodyActor = (c: Context<AppEnv>, body: Body) =>
      actorOf(c, sessionIdOf(body) ?? sessionIdQuery(c));
    const hub = () => {
      if (browser.extensions === null || deps.pairing === undefined) {
        throw new HttpError(
          404,
          "not_found",
          "This server does not offer driving your own Chrome.",
        );
      }
      return { extensions: browser.extensions, pairing: deps.pairing };
    };

    app.get("/status", async (c) =>
      c.json(
        (await browser.status(queryActor(c), sessionIdQuery(c))) satisfies BuiltinBrowserStatus,
      ),
    );

    app.get("/backend", (c) =>
      c.json(browser.backendChoice(queryActor(c)) satisfies BrowserBackendResponse),
    );

    app.put("/backend", async (c) => {
      requireHuman(c);
      const body = await jsonBody(c);
      const backend = body.backend;
      if (typeof backend !== "string" || !BACKENDS.includes(backend as BrowserBackend)) {
        throw badRequest('backend is "builtin" or "chrome".');
      }
      const actor = { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin };
      return c.json(
        browser.setBackend(actor, backend as BrowserBackend) satisfies BrowserBackendResponse,
      );
    });

    app.get("/user-input", (c) =>
      c.json(browser.userInput(actorOf(c, undefined)) satisfies BrowserUserInputResponse),
    );

    app.put("/user-input", async (c) => {
      requireHuman(c);
      const body = await jsonBody(c);
      const allow = optBool(body, "allowWhileDriving");
      if (allow === undefined) throw badRequest("allowWhileDriving is required: true or false.");
      return c.json(
        browser.setUserInput(actorOf(c, undefined), allow) satisfies BrowserUserInputResponse,
      );
    });

    app.put("/links", async (c) => {
      requireHuman(c);
      const body = await jsonBody(c);
      const links = body.links;
      if (typeof links !== "string" || !LINKS.includes(links as BrowserLinks)) {
        throw badRequest('links is "builtin" or "system".');
      }
      return c.json(
        browser.setLinks(
          actorOf(c, undefined),
          links as BrowserLinks,
        ) satisfies BrowserLinksResponse,
      );
    });

    app.post("/extension/pairings", (c) => {
      requireHuman(c);
      const { extensions, pairing } = hub();
      const userId = c.var.user.userId;
      if (extensions.unavailability(userId) === "extension_disabled") {
        throw new BrowserUnavailableError("extension_disabled");
      }
      const minted = pairing.mint(userId);
      return c.json({
        ...minted,
        // The address the extension is to pair with is the one the browser is on. Not the
        // request's `Origin`: a call over the API socket carries none, and a relay may rewrite it.
        origin: publicOriginOf(c, deps.trustProxy ?? false),
      } satisfies BrowserExtensionPairingResponse);
    });

    app.get("/extension", (c) =>
      c.json(hub().extensions.list(c.var.user.userId) satisfies BrowserExtensionsResponse),
    );

    app.delete("/extension/:id", (c) => {
      if (!hub().extensions.revoke(c.var.user.userId, c.req.param("id"))) {
        throw new HttpError(404, "not_found", "No Chrome with that id is paired to your account.");
      }
      return c.body(null, 204);
    });

    const management = deps.resourceAccess;
    if (management) {
      const path = "/projects/:projectId/session-resources";
      app.get(path, (c) => {
        requireHuman(c);
        const actor = actorOf(c, undefined);
        return c.json(
          countSessionResources(management, actor.userId, c.req.param("projectId"), () =>
            browser.managedTabInventory(actor),
          ),
        );
      });
      const groupPath = "/projects/:projectId/session-resources/:sessionId/tabs";
      const groupActor = (c: Context<AppEnv>, projectId: string, sessionId: string) => {
        requireHuman(c);
        const actor = actorOf(c, sessionId);
        management.access.requireProjectAccess(actor.userId, projectId);
        if (management.sessions.findById(sessionId)?.projectId !== projectId)
          throw new HttpError(404, "session_not_found", "Session is unavailable.");
        return actor;
      };
      app.get(groupPath, (c) => {
        const { projectId, sessionId } = c.req.param();
        const actor = groupActor(c, projectId, sessionId);
        return c.json({
          tabs: browser.managedTabs(actor).filter((tab) => tab.sessionId === sessionId),
        });
      });
      app.post(groupPath, async (c) => {
        const { projectId, sessionId } = c.req.param();
        const actor = groupActor(c, projectId, sessionId);
        const body = await jsonBody(c);
        return c.json(
          { tab: await browser.openManagedTab(actor, sessionId, optString(body, "url")) },
          201,
        );
      });
      app.post(`${groupPath}/:tab/activate` as const, async (c) => {
        const { projectId, sessionId, tab } = c.req.param();
        await browser.activateManagedTab(
          groupActor(c, projectId, sessionId),
          Number(tab),
          sessionId,
        );
        return c.body(null, 204);
      });
      app.delete(`${groupPath}/:tab` as const, async (c) => {
        const { projectId, sessionId, tab } = c.req.param();
        const actor = groupActor(c, projectId!, sessionId!);
        await browser.closeManagedTab(actor, Number(tab), sessionId!);
        return c.body(null, 204);
      });
      app.post(path + "/close", async (c) => {
        requireHuman(c);
        const actor = actorOf(c, undefined);
        const body = await jsonBody(c);
        return c.json(
          await closeSessionResources(
            management,
            actor.userId,
            c.req.param("projectId")!,
            body.sessionIds,
            () => browser.managedTabs(actor),
            (id, sessionId) => browser.closeManagedTab(actor, id, sessionId),
          ),
        );
      });
    }
    app.get("/tabs", async (c) => c.json(await browser.listTabs(queryActor(c), sessionIdQuery(c))));

    app.post("/tabs", async (c) => {
      const body = await jsonBody(c);
      const url = optString(body, "url");
      const activate = optBool(body, "activate");
      // A person's link click; an agent's new tab is never a user's page.
      const userPage = c.var.sessionVia !== "token" && optBool(body, "userPage") === true;
      const sessionId = sessionIdOf(body);
      const projectId = c.var.sessionVia === "token" ? undefined : optString(body, "projectId");
      const machineId = await machineOfCall(
        c,
        sessionId,
        projectId,
        c.var.sessionVia === "token" ? undefined : optString(body, "machineId"),
      );
      if (machineId === null) throw sessionNotFound();
      if (machineId !== undefined) {
        // A conversation on a machine (its panel, a link in it): the page is held here for that
        // machine's Session, which the machine vouched for rather than this server's index.
        const actor = { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin };
        const tab = await browser.openTab(actor, {
          ...(url !== undefined ? { url } : {}),
          ...(activate !== undefined ? { activate } : {}),
          sessionId,
          projectId,
          machineId,
        });
        return c.json({ tab } satisfies { tab: BuiltinBrowserTab });
      }
      const actor = bodyActor(c, body);
      if (projectId !== undefined && management) {
        management.access.requireProjectAccess(actor.userId, projectId);
        if (
          sessionId !== undefined &&
          (management.sessions.findById(sessionId)?.projectId ?? draftProject(sessionId)) !==
            projectId
        ) {
          throw new HttpError(404, "session_not_found", "Session is unavailable.");
        }
      }
      const tab = await browser.openTab(actor, {
        ...(projectId !== undefined ? { projectId } : {}),
        ...(url !== undefined ? { url } : {}),
        ...(activate !== undefined ? { activate } : {}),
        ...(userPage ? { userPage } : {}),
        ...(sessionId !== undefined ? { sessionId } : {}),
      });
      return c.json({ tab } satisfies { tab: BuiltinBrowserTab });
    });

    app.post("/tabs/session", async (c) => {
      requireHuman(c);
      const body = await jsonBody(c);
      const fromSessionId = requiredString(body, "fromSessionId").slice(0, 200);
      const sessionId = requiredString(body, "sessionId").slice(0, 200);
      if (management) {
        const target = management.sessions.findById(sessionId);
        const sourceProject =
          management.sessions.findById(fromSessionId)?.projectId ?? draftProject(fromSessionId);
        if (target === null && sourceProject !== undefined) {
          // A draft whose first send created its Session on a machine: the pages stay here, held
          // for that machine's Session once a machine of the draft's Project vouches for it.
          const machineId = await machineOfCall(c, sessionId, sourceProject, undefined);
          if (machineId === null || machineId === undefined) throw sessionNotFound();
          const own = { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin };
          browser.adoptSession(own, fromSessionId, sessionId, machineId);
          return c.body(null, 204);
        }
        if (!target || target.projectId !== sourceProject) throw sessionNotFound();
      }
      browser.adoptSession(actorOf(c, sessionId), fromSessionId, sessionId);
      return c.body(null, 204);
    });

    app.post("/tabs/claim", async (c) => {
      const body = await jsonBody(c);
      const requestId = requiredString(body, "requestId");
      const tabId = optInt(body, "tabId", 0, Number.MAX_SAFE_INTEGER);
      if (tabId === undefined) throw badRequest("tabId is required.");
      await browser.claim(actorOf(c, undefined), requestId, tabId);
      return c.body(null, 204);
    });

    app.post("/tabs/on-screen", async (c) => {
      const body = await jsonBody(c);
      const tabId = body.tabId;
      if (
        tabId !== null &&
        (typeof tabId !== "number" || !Number.isSafeInteger(tabId) || tabId < 0)
      ) {
        throw badRequest("tabId is the tab on screen, or null for none.");
      }
      browser.setOnScreen(actorOf(c, undefined), tabId);
      return c.body(null, 204);
    });

    app.post("/tabs/:tab/activate", async (c) => {
      const body = await jsonBody(c);
      const tab = await browser.activate(
        bodyActor(c, body),
        c.req.param("tab"),
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json({ tab } satisfies { tab: BuiltinBrowserTab });
    });

    app.post("/tabs/:tab/control", async (c) => {
      requireHuman(c);
      const body = await jsonBody(c);
      const to = body.to;
      if (to !== "user" && to !== "agent") throw badRequest('to is "user" or "agent".');
      const lease = await browser.control(actorOf(c, undefined), c.req.param("tab"), to);
      return c.json({ lease } satisfies { lease: BuiltinBrowserLease });
    });

    app.delete("/tabs/:tab", async (c) => {
      await browser.close(queryActor(c), c.req.param("tab"), sessionIdQuery(c));
      return c.body(null, 204);
    });

    app.post("/tabs/:tab/navigate", async (c) => {
      const body = await jsonBody(c);
      const tab = await browser.navigate(
        bodyActor(c, body),
        c.req.param("tab"),
        body.url,
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json({ tab } satisfies { tab: BuiltinBrowserTab });
    });

    app.post("/tabs/:tab/scan", async (c) => {
      const body = await jsonBody(c);
      const textOnly = optBool(body, "textOnly");
      const maxChars = optInt(body, "maxChars", 500, 2_000_000);
      const instruction = optString(body, "instruction");
      const full = optBool(body, "full");
      const within = targetFrom({ selector: optString(body, "within") });
      const result = await browser.scan(
        bodyActor(c, body),
        c.req.param("tab"),
        {
          ...(textOnly !== undefined ? { textOnly } : {}),
          ...(maxChars !== undefined ? { maxChars } : {}),
          ...(instruction !== undefined ? { instruction } : {}),
          ...(full !== undefined ? { full } : {}),
          ...(within !== undefined ? { within } : {}),
        },
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json(result);
    });

    app.post("/tabs/:tab/exec", async (c) => {
      const body = await jsonBody(c);
      const script = requiredString(body, "script");
      const noMonitor = optBool(body, "noMonitor");
      const timeoutMs = optInt(body, "timeoutMs", 1_000, 600_000);
      const acceptDialogs = optBool(body, "acceptDialogs");
      const result = await browser.exec(
        bodyActor(c, body),
        c.req.param("tab"),
        script,
        {
          ...(noMonitor !== undefined ? { noMonitor } : {}),
          ...(timeoutMs !== undefined ? { timeoutMs } : {}),
          ...(acceptDialogs !== undefined ? { acceptDialogs } : {}),
        },
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json(result);
    });

    app.post("/tabs/:tab/click", async (c) => {
      const body = await jsonBody(c);
      const target = targetFrom({
        selector: optString(body, "selector"),
        index: optInt(body, "index", 0, 100_000),
        ref: optString(body, "ref"),
        x: optNumber(body, "x"),
        y: optNumber(body, "y"),
      });
      if (target === undefined) {
        throw badRequest(
          "Name the element to click with selector (and index) or ref, or a point with x and y.",
        );
      }
      const acceptDialogs = optBool(body, "acceptDialogs");
      return c.json(
        await browser.click(
          bodyActor(c, body),
          c.req.param("tab"),
          target,
          acceptDialogs !== undefined ? { acceptDialogs } : {},
          sessionIdOf(body) ?? sessionIdQuery(c),
        ),
      );
    });

    app.post("/tabs/:tab/type", async (c) => {
      const body = await jsonBody(c);
      const text = requiredString(body, "text", true);
      const target = targetFrom({
        selector: optString(body, "selector"),
        index: optInt(body, "index", 0, 100_000),
        ref: optString(body, "ref"),
      });
      const submit = optBool(body, "submit");
      const acceptDialogs = optBool(body, "acceptDialogs");
      return c.json(
        await browser.type(
          bodyActor(c, body),
          c.req.param("tab"),
          {
            text,
            ...(target !== undefined ? { target } : {}),
            ...(submit !== undefined ? { submit } : {}),
            ...(acceptDialogs !== undefined ? { acceptDialogs } : {}),
          },
          sessionIdOf(body) ?? sessionIdQuery(c),
        ),
      );
    });

    app.post("/tabs/:tab/wait", async (c) => {
      const body = await jsonBody(c);
      const condition = waitCondition(body);
      const timeoutMs = optInt(body, "timeoutMs", 0, 120_000);
      return c.json(
        await browser.wait(
          bodyActor(c, body),
          c.req.param("tab"),
          condition,
          timeoutMs,
          sessionIdOf(body) ?? sessionIdQuery(c),
        ),
      );
    });

    app.post("/tabs/:tab/screenshot", async (c) => {
      const body = await jsonBody(c);
      const fullPage = optBool(body, "fullPage");
      const shot = await browser.screenshot(
        bodyActor(c, body),
        c.req.param("tab"),
        fullPage !== undefined ? { fullPage } : {},
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json(shot satisfies BuiltinBrowserScreenshot);
    });

    app.post("/tabs/:tab/cdp", async (c) => {
      const body = await jsonBody(c);
      const method = requiredString(body, "method");
      if (!/^[A-Za-z]+\.[A-Za-z]+$/.test(method)) {
        throw badRequest("method is a CDP method name, Domain.method (e.g. Page.navigate).");
      }
      const params = body.params;
      if (
        params !== undefined &&
        (typeof params !== "object" || params === null || Array.isArray(params))
      ) {
        throw badRequest("params must be a JSON object.");
      }
      const result = await browser.cdp(
        bodyActor(c, body),
        c.req.param("tab"),
        method,
        params as Record<string, unknown> | undefined,
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json({ result });
    });

    app.post("/tabs/:tab/viewport", async (c) => {
      const body = await jsonBody(c);
      const result = await browser.resize(
        bodyActor(c, body),
        c.req.param("tab"),
        viewportRequest(body),
        sessionIdOf(body) ?? sessionIdQuery(c),
      );
      return c.json(result satisfies BuiltinBrowserViewportResult);
    });

    app.get("/import/sources", async (c) =>
      c.json(
        (await browser.listImportSources(
          queryActor(c),
        )) satisfies BuiltinBrowserImportSourcesResponse,
      ),
    );

    app.post("/import", async (c) => {
      const body = await jsonBody(c);
      const sourceId = requiredString(body, "sourceId");
      const cookies = optBool(body, "cookies");
      const history = optBool(body, "history");
      const domains = body.domains;
      if (
        domains !== undefined &&
        (!Array.isArray(domains) || !domains.every((d) => typeof d === "string"))
      ) {
        throw badRequest("domains must be a list of site names.");
      }
      const result = await browser.importFrom(bodyActor(c, body), {
        sourceId,
        ...(sessionIdOf(body) !== undefined ? { sessionId: sessionIdOf(body)! } : {}),
        ...(c.var.sessionVia !== "token" && typeof body.projectId === "string"
          ? { projectId: body.projectId }
          : {}),
        ...(cookies !== undefined ? { cookies } : {}),
        ...(history !== undefined ? { history } : {}),
        ...(Array.isArray(domains)
          ? { domains: (domains as string[]).map((d) => d.trim()).filter((d) => d !== "") }
          : {}),
      });
      return c.json(result satisfies BuiltinBrowserImportResult);
    });

    app.get("/settings", async (c) => {
      if (!c.var.user.isAdmin) throw adminRequired();
      return c.json((await browser.getSettings()) satisfies BuiltinBrowserSettings);
    });

    app.put("/settings", async (c) => {
      if (!c.var.user.isAdmin) throw adminRequired();
      const body = await jsonBody(c);
      if (!("homepage" in body)) {
        throw badRequest("homepage is required: a web address, or null for none.");
      }
      const saved = await browser.updateSettings({ homepage: body.homepage });
      return c.json(saved satisfies BuiltinBrowserSettings);
    });

    app.get("/history", (c) => {
      const raw = c.req.query("limit");
      const limit = raw === undefined || raw === "" ? 20 : Number(raw);
      if (!Number.isSafeInteger(limit) || limit < 1 || limit > 500) {
        throw badRequest("limit must be an integer from 1 to 500.");
      }
      const entries = browser.searchHistory(queryActor(c), c.req.query("q") ?? "", limit);
      return c.json({ entries } satisfies BuiltinBrowserHistoryResponse);
    });

    app.get("/site-icons/:site", async (c) => {
      if (!c.var.user.isAdmin) throw adminRequired();
      const icon = await browser.siteIcon(c.req.param("site"));
      if (icon === null)
        throw new HttpError(404, "no_icon", "No icon could be had from that site.");
      return c.body(new Uint8Array(icon.bytes), 200, {
        "content-type": icon.contentType,
        // Kept by the page a day, so opening a new tab does not ask again.
        "cache-control": "private, max-age=86400",
        "x-content-type-options": "nosniff",
        // A site's SVG opened as a page on the app's origin must not run its script.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      });
    });

    app.delete("/history", (c) => {
      browser.clearHistory(queryActor(c));
      return c.body(null, 204);
    });

    app.post("/clear-data", async (c) => {
      const body = await jsonBody(c);
      const storages = body.storages;
      if (
        !Array.isArray(storages) ||
        storages.length === 0 ||
        !storages.every((s) => typeof s === "string" && STORAGES.has(s))
      ) {
        throw badRequest('storages is a non-empty list of "cookies", "cache" and "storage".');
      }
      const projectId = c.var.sessionVia === "token" ? undefined : optString(body, "projectId");
      // A conversation on a machine clears its Project's partition here, as one on this server does.
      const machineId = await machineOfCall(c, sessionIdOf(body), projectId, undefined);
      if (machineId === null) throw sessionNotFound();
      await browser.clearData(
        machineId === undefined
          ? bodyActor(c, body)
          : { userId: c.var.user.userId, isAdmin: c.var.user.isAdmin },
        storages as ("cookies" | "cache" | "storage")[],
        sessionIdOf(body),
        projectId,
      );
      return c.body(null, 204);
    });
  };
}

/**
 * POST /api/builtin-browser/extension/pair, mounted in front of the cookie gate: the extension's
 * options page trades the user's pairing code for its token. No cookie is read — the code is the
 * credential. The extension calls from its own origin (extension-origin.ts), so this one route
 * answers CORS for it — the preflight too, including Chrome's Private Network Access one for a
 * server on the loopback or the LAN; any other Origin is refused outright, and a request with
 * none (a tool, a test) is let through.
 */
export function extensionPairRoutes(pairing: ExtensionPairing | null): RouteMount {
  return (app) => {
    /** The extension's origin may read the answer; a web page's is refused, none is a tool. */
    const answer = (c: Context<AppEnv>, respond: () => Response | Promise<Response>) => {
      const origin = c.req.header("origin");
      if (origin !== undefined && !isPenguinExtensionOrigin(origin)) {
        return c.json(
          errorBody("forbidden_origin", "Only the PenguinHarness Browser extension pairs here."),
          403,
        );
      }
      if (origin !== undefined) {
        c.header("Access-Control-Allow-Origin", origin);
        c.header("Vary", "Origin");
      }
      return respond();
    };
    app.options("/", (c) =>
      answer(c, () => {
        c.header("Access-Control-Allow-Methods", "POST, OPTIONS");
        c.header("Access-Control-Allow-Headers", "content-type");
        c.header("Access-Control-Max-Age", "600");
        if (c.req.header("access-control-request-private-network") === "true") {
          c.header("Access-Control-Allow-Private-Network", "true");
        }
        return c.body(null, 204);
      }),
    );
    app.post("/", (c) =>
      answer(c, async () => {
        try {
          if (pairing === null) {
            throw new HttpError(
              404,
              "not_found",
              "This server does not offer driving your own Chrome.",
            );
          }
          const body = await jsonBody(c);
          const paired = pairing.pair({
            code: requiredString(body, "code"),
            name: requiredString(body, "name"),
            version: requiredString(body, "version"),
          });
          return c.json(paired satisfies BrowserExtensionPairResponse);
        } catch (err) {
          // Answered here, with the CORS headers, so the extension can read why.
          if (err instanceof HttpError) {
            return c.json(errorBody(err.code, err.message), err.status as 400);
          }
          throw err;
        }
      }),
    );
  };
}
