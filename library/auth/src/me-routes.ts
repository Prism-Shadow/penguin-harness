/**
 * Current-user auth and identity routes: GET /api/me, PUT /api/me/password, PUT /api/me/profile.
 *
 * The profile (nickname + avatar) is a column pair on `users` rather than a prefs key: it is
 * read back by surfaces other than the browser that wrote it (the admin user list names the
 * nickname), and a blob capped at 128 KiB does not belong in a free-form JSON document that
 * every unrelated writer re-serializes whole.
 *
 * User preferences (/prefs, /background-image) live in @prismshadow/penguin-library-setting,
 * and unsent drafts (/drafts) live in @prismshadow/penguin-library-workspace. The server's
 * MeRoutes component composes all three sub-routers under /api/me and injects the narrow
 * cross-domain ports below so this package has no dependency on setting or workspace.
 */
import type { Auth } from "./auth.js";
import { projectSessionVia } from "./authenticator.js";
import { toUserInfo } from "@prismshadow/penguin-library-principal";
import type { Users } from "@prismshadow/penguin-library-principal";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { AVATAR_MAX_CHARS } from "@prismshadow/penguin-library-http/avatar-limits";
import { cookieOptions, sessionCookieName } from "./middleware.js";
import { resolveRequestAmr, type AppEnv } from "./app-env.js";
import { badRequest, readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import type {
  MeResponse,
  PasswordChangeRequest,
  UpdateProfileRequest,
  UpdateProfileResponse,
  UploadLimits,
} from "./types.js";

export type {
  MeResponse,
  PasswordChangeRequest,
  UpdateProfileRequest,
  UpdateProfileResponse,
  UploadLimits,
};

/**
 * The server's preview-target resolver (services/preview-token.ts resolvePreviewTarget),
 * restated at the consumer: the one fact GET /api/me needs of it is whether this request's
 * host has an isolated preview origin.
 */
export type PreviewTargetResolver = (
  requestUrl: string,
  hostHeader: string | undefined,
  configuredOrigin: string | null,
  serverBind: { host: string; port: number },
) => { origin: string; host: string } | null;

/** The fixed (non-admin-settable) upload-limit constants, injected by the server's component. */
export interface FixedUploadLimits {
  /** Per-message file count. */
  attachmentMaxCount: number;
  /** Per-image cap for images that ride the conversation inline. */
  imageMaxMb: number;
  /** Per-message image count. */
  imageMaxCount: number;
  /** The range the two admin-settable limits may be set to. */
  attachmentLimitMinMb: number;
  attachmentLimitMaxMb: number;
}

/** Narrow port for the two server-wide settings GET /api/me surfaces (avoids an auth -> setting cycle). */
export interface MeSettingsReader {
  getAttachmentLimitsMb(): { attachmentMaxMb: number; attachmentTotalMb: number };
  getCompanyMode(): boolean;
}

/** What this route group reaches — bound by its module (the server's src/modules). */
export interface MeRouteDeps {
  authService: Auth;
  config: Pick<Config, "host" | "port" | "previewOrigin" | "trustProxy">;
  serverSettingsRepo: MeSettingsReader;
  /** The `users` table itself, for the one route that writes a column no service owns (PUT /api/me/profile). */
  usersRepo: Users;
  /** The fixed upload-limit constants (the setting domain's attachment-limits file owns the numbers). */
  fixedUploadLimits: FixedUploadLimits;
  /** The server's preview-target resolver. */
  resolvePreviewTarget: PreviewTargetResolver;
}

/** Nickname bounds, counted in user-perceived code points so a CJK name is 32 characters, not 96. */
const DISPLAY_NAME_MIN = 1;
const DISPLAY_NAME_MAX = 32;

/** The three formats the picker offers, all of which every target browser can re-encode. */
const AVATAR_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;

/**
 * The stored form of a nickname: trimmed, since leading and trailing spaces are invisible in
 * every surface that renders it and would make two names look identical. Length is measured in
 * code points (Array.from) rather than UTF-16 units, so a 32-character Chinese name fits and a
 * 32-emoji one does not sneak past a byte count.
 */
function parseDisplayName(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== "string") throw badRequest("displayName must be a string or null.");
  const trimmed = raw.trim();
  const length = Array.from(trimmed).length;
  if (length < DISPLAY_NAME_MIN || length > DISPLAY_NAME_MAX) {
    throw badRequest(
      `displayName must be ${DISPLAY_NAME_MIN} to ${DISPLAY_NAME_MAX} characters once trimmed.`,
    );
  }
  // Control characters carry no glyph: they would let a name imitate another one, or break the
  // line it is rendered on.
  if (/\p{Cc}/u.test(trimmed)) {
    throw badRequest("displayName must not contain control characters.");
  }
  return trimmed;
}

/** The stored form of an avatar: the data URL itself, validated shape-first, then decoded. */
function parseAvatar(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== "string") throw badRequest("avatar must be a string or null.");
  // Length first: the pattern below is linear in the input, and a caller may send megabytes.
  if (raw.length > AVATAR_MAX_CHARS) {
    throw badRequest(`avatar must be at most ${AVATAR_MAX_CHARS} characters.`);
  }
  if (!AVATAR_DATA_URL.test(raw)) {
    throw badRequest(
      "avatar must be a base64 data URL of type image/png, image/jpeg or image/webp.",
    );
  }
  const payload = raw.slice(raw.indexOf(",") + 1);
  // The pattern admits the alphabet but not the arithmetic: a length that is 1 mod 4, or padding
  // in the middle, is not decodable base64 and would be stored as an <img src> that never loads.
  let decodedLength: number;
  try {
    decodedLength = atob(payload).length;
  } catch {
    throw badRequest("avatar is not valid base64.");
  }
  if (decodedLength === 0) throw badRequest("avatar is not valid base64.");
  return raw;
}

export function meRoutes(deps: MeRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/", (c) => {
    // previewIsolated depends on the host this request came in on, so it is computed
    // here rather than stored: the same server answers on 127.0.0.1, localhost and
    // possibly a LAN address, and only the first two have a loopback counterpart.
    const target = deps.resolvePreviewTarget(
      c.req.url,
      c.req.header("host"),
      deps.config.previewOrigin,
      deps.config,
    );
    // Read per request, not captured once: an admin's change to the limits reaches an already
    // open tab on its next /api/me (a reload, or the settings dialog's own refresh) without a
    // server restart, and a tab that never refetches simply keeps proposing the older number —
    // the server re-validates every upload against the current one regardless.
    const amr = resolveRequestAmr(c.var);
    if (amr === null) {
      throw new HttpError(401, "unauthorized", "Authentication context is missing.");
    }
    return c.json({
      user: toUserInfo(c.var.user),
      previewIsolated: target !== null,
      sessionVia: projectSessionVia(amr),
      uploadLimits: {
        ...deps.serverSettingsRepo.getAttachmentLimitsMb(),
        attachmentMaxCount: deps.fixedUploadLimits.attachmentMaxCount,
        imageMaxMb: deps.fixedUploadLimits.imageMaxMb,
        imageMaxCount: deps.fixedUploadLimits.imageMaxCount,
        attachmentLimitMinMb: deps.fixedUploadLimits.attachmentLimitMinMb,
        attachmentLimitMaxMb: deps.fixedUploadLimits.attachmentLimitMaxMb,
      },
      companyMode: deps.serverSettingsRepo.getCompanyMode(),
    } satisfies MeResponse);
  });

  // Self-service password change (user settings): validates the old password; on success, the initial-password prompt disappears from GET /api/me.
  // Two kinds of session may omit oldPassword, because for them there is no old password to
  // know — the account's current one is random and was never shown: the desktop app's own
  // window (a session the shell minted into the data root, whoever started the server), and a
  // session claimed through this boot's first-login link.
  app.put("/password", async (c) => {
    const body = await readJson(c);
    const newPassword = requireString(body, "newPassword", { label: "newPassword" });
    const amr = resolveRequestAmr(c.var);
    const desktopSession = amr?.isDesktop ?? false;
    const setupSession = amr?.isSetup ?? false;
    if ((desktopSession || setupSession) && body.oldPassword === undefined) {
      await deps.authService.setInitialPassword(c.var.user.userId, newPassword);
      // Claiming deletes every first-login session, this request's included, so without a
      // replacement the next call 401s and a brand-new user lands back on the login page.
      // Signed in with the password just set: an ordinary login, not a session given on trust.
      if (setupSession) {
        const { token } = await deps.authService.login(c.var.user.userId, newPassword);
        setCookie(
          c,
          sessionCookieName(c.req.url, c.req.header("origin") !== undefined),
          token,
          cookieOptions(c, deps.authService.sessionTtlMs, deps.config.trustProxy),
        );
      }
    } else {
      const oldPassword = requireString(body, "oldPassword", { label: "oldPassword" });
      await deps.authService.changePassword(c.var.user.userId, oldPassword, newPassword);
    }
    return c.body(null, 204);
  });

  /**
   * Nickname and avatar, as a patch: an absent field keeps what is stored, `null` clears it.
   *
   * Open to EVERY authenticated session, the desktop shell's own token session included —
   * deliberately not the password route's gate above. That gate exists because a password
   * change needs a password to check against, which a token session has never seen; a profile
   * is just the account's own display data, and the shell's window is a signed-in account like
   * any other.
   */
  app.put("/profile", async (c) => {
    const body = await readJson(c);
    const patch: UpdateProfileRequest = {};
    if (body.displayName !== undefined) patch.displayName = parseDisplayName(body.displayName);
    if (body.avatar !== undefined) patch.avatar = parseAvatar(body.avatar);
    // A body naming neither field cannot mean anything: answering 200 with the row unchanged
    // would let a client's typo read as a successful save.
    if (patch.displayName === undefined && patch.avatar === undefined) {
      throw badRequest("Request body must name displayName or avatar.");
    }
    deps.usersRepo.updateProfile(c.var.user.userId, patch);
    const updated = deps.usersRepo.findById(c.var.user.userId);
    if (updated === null) {
      // The session resolved to this user one middleware ago, so the row can only be gone if
      // an admin deleted the account mid-request.
      throw new HttpError(404, "not_found", "Account no longer exists.");
    }
    return c.json({ user: toUserInfo(updated) } satisfies UpdateProfileResponse);
  });

  return app;
}
