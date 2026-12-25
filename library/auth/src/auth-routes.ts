/**
 * Auth routes: POST /api/auth/login | logout, GET /api/auth/claim.
 * No self-registration: users are created by an admin in the user backend (/api/admin/users).
 * Login issues a cookie session; logout deletes its row and clears the cookie.
 *
 * `claim` is the one password-free entry, and answers a browser with no session yet: only the
 * server can set an HttpOnly cookie, hence a GET that redirects rather than a call.
 *
 * The route group itself is this package's; the @Component that binds it into the platform
 * tree stays with the server (it reaches the HMR layer's `Config` and `Desktop` capability
 * handles, which a library cannot name), so the server's `http/routes/auth.ts` re-exports
 * everything here and keeps the component.
 */
import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cookieOptions, sessionCookieName, sessionCookies } from "./middleware.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import type { Auth } from "./auth.js";
import type { UserInfo } from "@prismshadow/penguin-library-principal";

/** POST /api/auth/login's body. */
export interface AuthLoginRequest {
  userId: string;
  password: string;
}

/** POST /api/auth/login. */
export interface AuthResponse {
  user: UserInfo;
}

/** What the group reaches: the service and the cookie settings. */
export interface AuthRouteDeps {
  authService: Auth;
  config: Pick<Config, "trustProxy">;
}

export function authRoutes(deps: AuthRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.post("/login", async (c) => {
    const body = await readJson(c);
    const userId = requireString(body, "userId", { label: "userId" });
    const password = requireString(body, "password", { label: "password" });
    const { user, token } = await deps.authService.login(userId, password);
    setCookie(
      c,
      sessionCookieName(c.req.url, c.req.header("origin") !== undefined),
      token,
      cookieOptions(c, deps.authService.sessionTtlMs, deps.config.trustProxy),
    );
    return c.json({ user } satisfies AuthResponse);
  });

  app.post("/logout", (c) => {
    // Signs out every session of THIS server the request holds, under either name. The plain
    // name may carry another instance's token (one that predates per-port names): that token
    // is not ours, and its cookie is left alone.
    for (const { name, token } of sessionCookies(getCookie(c), c.req.url)) {
      if (deps.authService.authenticateWithMeta(token) === null) continue;
      deps.authService.logout(token);
      deleteCookie(c, name, { path: "/" });
    }
    return c.body(null, 204);
  });

  /**
   * The first-login link: it keeps working until a password exists — a link a mail client may
   * prefetch cannot afford to be one-shot, and until then the account protects nothing. (The
   * desktop app no longer claims anything here: it signs its window in with a session it mints
   * into the data root, whoever started the server.)
   */
  app.get("/claim", (c) => {
    const token = c.req.query("token") ?? "";
    const session = deps.authService.redeemFirstLogin(token);
    // A browser is at the other end of this navigation, so the refusal answers a browser
    // too: an error body would leave the visitor staring at raw JSON with nothing to act
    // on. The login page takes it from here, form included, with the advice for a link that
    // has to come from whoever runs the server.
    if (session === null) return c.redirect("/login?claimFailed=server", 302);
    setCookie(
      c,
      // A link, so a browser followed it: a navigation carries no Origin to tell by.
      sessionCookieName(c.req.url, true),
      session,
      cookieOptions(c, deps.authService.sessionTtlMs, deps.config.trustProxy),
    );
    return c.redirect("/", 302);
  });

  // The group owns its prefix: an unknown path here is not found, never a 401 from the
  // cookie gate behind it (there is no register endpoint, and a probe learns nothing).
  app.all("/*", () => {
    throw new HttpError(404, "not_found", "Not found.");
  });

  return app;
}
