/**
 * Auth routes: POST /api/auth/login | challenge | logout, GET /api/auth/claim.
 * No self-registration: users are created by an admin in the user backend (/api/admin/users).
 * Login and challenge completion run through {@link Authenticator}; logout revokes sessions
 * belonging to this server and clears their cookies.
 *
 * `claim` is the one password-free entry, and answers a browser with no session yet: only the
 * server can set an HttpOnly cookie, hence a GET that redirects rather than a call.
 */
import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { cookieOptions, sessionCookieName, sessionCookies } from "./middleware.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import type { Auth, UserFinder, UserInfo } from "./auth.js";
import type { AuthOutcome, Authenticator } from "./authenticator.js";
import { toUserInfo } from "./service.js";

/** POST /api/auth/login's body. */
export interface AuthLoginRequest {
  userId: string;
  password: string;
}

/** POST /api/auth/login and POST /api/auth/challenge authenticated response. */
export interface AuthResponse {
  user: UserInfo;
}

/** What the group reaches: authenticator, user lookup, first-login claim, and cookie settings. */
export interface AuthRouteDeps {
  authenticator: Authenticator;
  users: UserFinder;
  authService: Pick<Auth, "redeemFirstLogin">;
  config: Pick<Config, "trustProxy">;
}

export function authRoutes(deps: AuthRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  const answerOutcome = (
    c: Context<AppEnv>,
    outcome: AuthOutcome,
    missingError: { code: string; message: string },
  ) => {
    if (outcome.status === "challenge_required") {
      return c.json(outcome, 202);
    }
    const row = deps.users.findById(outcome.context.principalId);
    if (!row) {
      deps.authenticator.logout(outcome.token);
      throw new HttpError(401, missingError.code, missingError.message);
    }
    setCookie(
      c,
      sessionCookieName(c.req.url, c.req.header("origin") !== undefined),
      outcome.token,
      cookieOptions(c, deps.authenticator.sessionTtlMs, deps.config.trustProxy),
    );
    return c.json({ user: toUserInfo(row) } satisfies AuthResponse);
  };

  app.post("/login", async (c) => {
    const body = await readJson(c);
    const userId = requireString(body, "userId", { label: "userId" });
    const password = requireString(body, "password", { label: "password" });
    const outcome = await deps.authenticator.authenticate({
      factor: "password",
      payload: { userId, password },
    });
    return answerOutcome(c, outcome, {
      code: "invalid_credentials",
      message: "Incorrect username or password.",
    });
  });

  app.post("/challenge", async (c) => {
    const body = await readJson(c);
    const challengeId = requireString(body, "challengeId", { label: "challengeId" });
    const factor = requireString(body, "factor", { label: "factor" });
    const outcome = await deps.authenticator.continueChallenge(challengeId, {
      factor,
      payload: body.payload,
    });
    return answerOutcome(c, outcome, {
      code: "invalid_challenge",
      message: "Account no longer exists.",
    });
  });

  app.post("/logout", (c) => {
    // Signs out every session of THIS server the request holds, under either name. The plain
    // name may carry another instance's token (one that predates per-port names): that token
    // is not ours, and its cookie is left alone.
    for (const { name, token } of sessionCookies(getCookie(c), c.req.url)) {
      if (!deps.authenticator.sessionIsLive(token)) continue;
      deps.authenticator.logout(token);
      deleteCookie(c, name, { path: "/" });
    }
    return c.body(null, 204);
  });

  /**
   * The first-login link: it keeps working until a password exists — a link a mail client may
   * prefetch cannot afford to be one-shot, and until then the account protects nothing.
   */
  app.get("/claim", (c) => {
    const token = c.req.query("token") ?? "";
    const session = deps.authService.redeemFirstLogin(token);
    if (session === null) return c.redirect("/login?claimFailed=server", 302);
    setCookie(
      c,
      sessionCookieName(c.req.url, true),
      session,
      cookieOptions(c, deps.authenticator.sessionTtlMs, deps.config.trustProxy),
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
