/**
 * Current-user routes: GET /api/me, PUT /api/me/password, PUT /api/me/profile,
 * GET|PUT /api/me/prefs, GET|PATCH /api/me/drafts, GET|PUT /api/me/background-image,
 * GET|POST /api/me/fonts, GET|DELETE /api/me/fonts/:id.
 * ui_prefs is free-form JSON (theme / lastProjectId / credentialGuideSeen, etc.): GET reads
 * it whole, PUT shallow-merges (PATCH semantics) — several independent writers each write
 * their own fields without clobbering each other. Free-form does not mean unbounded: a key
 * carrying user-authored text is validated and capped on the way in (draftShortcuts).
 *
 * The profile (nickname + avatar) is a column pair on `users` rather than a prefs key: it is
 * read back by surfaces other than the browser that wrote it (the admin user list names the
 * nickname), and a blob capped at 128 KiB does not belong in a free-form JSON document that
 * every unrelated writer re-serializes whole. The background image is kept apart for the same
 * reason, in a table of its own: ui_prefs carries only its id, which a browser compares with the
 * image it has cached before asking for the image itself.
 *
 * Drafts are rows rather than prefs keys: there are many of them, each is written on its own as
 * someone types, and each must go when the Session or Project it belongs to is deleted.
 *
 * The route group itself is this package's; the @Component that binds it into the platform tree
 * stays with the server (`http/routes/me.ts`), because it reaches the HMR layer's `Config` and
 * `Desktop` capability handles. The group's cross-domain values — the workspace validators and
 * bounds, the setting domain's keybinding validator and attachment caps, and the server's
 * preview-target resolver — arrive as injected ports on {@link MeRouteDeps}, wired by that
 * component: this package cannot depend on theirs.
 */
import type { Auth, UserInfo, Users } from "./auth.js";
import type {
  BackgroundImageStore,
  DraftWrite,
  StoredDraft,
  StoredFont,
  UserDraftsStore,
  UserFontsStore,
} from "./account-data.js";
import { FONT_MAX_BYTES, FONTS_MAX_BYTES, fontName } from "./font-facts.js";
import { readFontFile } from "./font-file.js";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { createHash } from "node:crypto";
import { AVATAR_MAX_CHARS } from "@prismshadow/penguin-library-http/avatar-limits";
import { toUserInfo } from "./service.js";
import { cookieOptions, sessionCookieName } from "./middleware.js";
import type { AppEnv } from "@prismshadow/penguin-library-http/app-env";
import { badRequest, readJson, requireString } from "@prismshadow/penguin-library-http/validate";
import { HttpError } from "@prismshadow/penguin-library-http/errors";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import type { Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import type { StoredKeybindings } from "@prismshadow/penguin-library-setting/types";
import type { BackgroundSettingsDto, OwnFontsDto, OwnThemeDto } from "./account-settings.js";
import { validateAccountSettings } from "./account-settings.js";

/** The cap this package enforces for a background image, in characters of the data URL (the server's api/types.ts re-exports it). */
export const BACKGROUND_IMAGE_MAX_CHARS = 1024 * 1024;

/** One draft-screen shortcut: a prompt the user wrote, filed under a name they chose. */
export interface DraftShortcut {
  /** Stable client-generated id: what an edit or a delete addresses the row by. Unique per user. */
  id: string;
  title: string;
  prompt: string;
}

/** A group balance pinned beside the user name: which Project's key reads which group's balance. */
export interface PinnedBalance {
  projectId: string;
  provider: string;
}

/**
 * User UI preferences (SQLite ui_prefs, free-form JSON; known keys declared here). The
 * structural copy of the server's `UiPrefs` DTO: every member is the Web App's own vocabulary,
 * and unknown keys ride the index signature. The server's `api/types.ts` keeps its own copy
 * until the routes restack closes and the two are consolidated.
 */
export interface UiPrefs {
  theme?: "light" | "dark";
  lastProjectId?: string;
  /** Whether the "no API key configured" guide has already been shown: once ever (on first visit to the chat page). */
  credentialGuideSeen?: boolean;
  /** The initial-password notice banner (app layout) was permanently dismissed by the user. */
  initialPasswordBannerDismissed?: boolean;
  /**
   * "I have dealt with this" markers for the dismissible to-do badges, per Project id and then
   * per trail (`skills` / `models` / `errors`). Replaced whole on every write, like `draftShortcuts`.
   */
  todoDismissed?: Record<string, Record<string, string>>;
  /**
   * Notices the user closed, by notice id, each the SIGNATURE of what it named when closed —
   * its items sorted, one per line — so it comes back when a new item appears.
   */
  noticesDismissed?: Record<string, string>;
  /**
   * The version this account last ran, which the Web App's one-time "updated to" notice compares
   * the running version against. Absent = no record (nothing is announced; the version is recorded).
   */
  lastSeenVersion?: string;
  /**
   * The draft screen's user-defined shortcuts, in display order. Replaced whole on every write
   * and bounded on write by the workspace domain's draft-shortcut validator (count, title
   * length and prompt length), because this is the one known key holding user-authored text
   * rather than a flag or an id.
   */
  draftShortcuts?: DraftShortcut[];
  /** Keyboard shortcut overrides, replaced whole on every write and validated by the keybindings validator (the setting domain library). */
  keybindings?: StoredKeybindings;
  /** Personal company-mode switch (default on): off only hides this user's mode switch; organizations keep running. */
  companyMode?: boolean;
  /** The work mode the user last chose in the shell: development (default) or company. */
  workMode?: "dev" | "company";
  /** The organization last opened in company mode, as `<projectId>/<orgId>`. */
  lastOrgKey?: string;
  /** The one group balance shown beside the user name (pinned on the models page); null when unpinned. */
  pinnedBalance?: PinnedBalance | null;
  /**
   * The apps the user muted, by Project id: each an app key as the sidebar's app rows name it
   * (`<agentId>/<workbenchId>`, a machine's prefixed `<machineId>:`, a system app's
   * `system_agent/<page key>`). Replaced whole on every write; an unmuted app leaves the list.
   */
  mutedApps?: Record<string, string[]>;
  /**
   * The browser this user's agents drive. Written only through PUT /api/builtin-browser/backend
   * (PUT /api/me/prefs refuses it): absent means built-in for an admin on the desktop, chrome
   * everywhere else.
   */
  browserBackend?: "builtin" | "chrome";
  /**
   * "Let me use the browser while the Agent drives" (default off). Written only through PUT
   * /api/builtin-browser/user-input (PUT /api/me/prefs refuses it).
   */
  browserAllowWhileDriving?: boolean;
  /**
   * Where a plain click on a web link in a conversation opens in the desktop app: the built-in
   * browser (absent, the default) or the system's default browser. Written only through PUT
   * /api/builtin-browser/links (PUT /api/me/prefs refuses it).
   */
  browserLinks?: "builtin" | "system";
  // ----- The Settings pages' preferences, which follow the account to every browser. Each is
  // the value the Web App keeps in that browser's cache (see its lib/account-sync), validated on
  // write by account-settings.ts for shape only: the Web App decides what a value means and
  // reads anything it does not know as its default. `null` reads as unset.
  /** Light / dark / follow the system. */
  themeMode?: string | null;
  /** Which theme renders the app (a theme id). */
  themeId?: string | null;
  /** The accent preset, or "neutral" for the theme's own. */
  accent?: string | null;
  /** The root text size step. */
  textSize?: string | null;
  /** The Latin face paired over the theme's own ("theme" = keep the theme's). */
  fontLatin?: string | null;
  /** The CJK face paired over the theme's own ("theme" = keep the theme's). */
  fontCjk?: string | null;
  /** The code's font: the theme's, or "own". */
  fontMono?: string | null;
  /** The user's own fonts, which show where the choice of that kind is "own". */
  ownFonts?: OwnFontsDto | null;
  /** The user's own themes, each a base theme and the values that differ from it. */
  ownThemes?: OwnThemeDto[] | null;
  /** The id of the own theme that shows; none when absent. */
  ownTheme?: string | null;
  /** Interface language: zh / en / system. */
  lang?: string | null;
  /** Display currency for prices. */
  currency?: string | null;
  /** The terminal's appearance: light / dark / follow the app. */
  terminalTheme?: string | null;
  /** Whether tool cards name the built-in tools by their short alias. */
  toolAliases?: boolean | null;
  /** How the conversation shows thinking and tool steps (the Web App's "standard", "expanded", "compact"). */
  activityDisplayMode?: string | null;
  /** Whether task-completion notifications were asked for (each browser still needs its own OS permission). */
  notifications?: boolean | null;
  /** Whether the floating dock launcher was put away. */
  launcherHidden?: boolean | null;
  /** Mid-run send mode: steer or queue as a follow-up. */
  steerMode?: string | null;
  /** The send key in chats and channels: Enter or the platform modifier plus Enter. */
  sendShortcut?: string | null;
  /** Whether the composer sends picked images at original quality rather than normalized. */
  uploadOriginalImages?: boolean | null;
  /** The plugin market's view: the list (the default) or the cover cards. */
  pluginsLayout?: string | null;
  /** The custom background's display settings; the image itself is GET|PUT /api/me/background-image. */
  background?: BackgroundSettingsDto | null;
  /**
   * Which background image the account holds, as an opaque id that changes whenever the image
   * does; absent or null when it holds none. Written only by PUT /api/me/background-image (PUT
   * /api/me/prefs refuses it): a browser compares it with the image it has cached and fetches
   * the image only when they differ.
   */
  backgroundImageId?: string | null;
  /**
   * The account's own arrangement of each Project's App Center, by Project id. Replaced only by
   * PUT /api/projects/:projectId/app-center/layout (PUT /api/me/prefs refuses it), which checks
   * the arrangement and lets go of those of Projects that no longer exist.
   */
  appCenterLayouts?: Record<string, unknown>;
  [key: string]: unknown;
}

/** GET /api/me/prefs. */
export interface PrefsResponse {
  prefs: UiPrefs;
}

/**
 * GET /api/me/drafts: every draft the account keeps, by key, as the JSON each was written with;
 * with `?key=`, that one alone.
 */
export interface DraftsResponse {
  drafts: Record<string, unknown>;
  /** The ones emptied last: sent or deleted, and not dropped to make room. */
  emptied?: string[];
}

/**
 * PATCH /api/me/drafts: drafts to write, by key; `null` removes one. Applied together. When the
 * account then holds more than its bound, its least recently written drafts outside this patch
 * are dropped.
 *
 * `known` names, by key, the states of the draft this page has seen, as their `draftMark`. A draft
 * the account holds in another state is left as it is and comes back in `held`, for the page to
 * join its own words to. A key without `known` is written whatever is stored.
 */
export interface DraftsPatchRequest {
  drafts: Record<string, unknown>;
  known?: Record<string, string[]>;
}

/** What a patch with `known` answers; one without answers 204. */
export interface DraftsPatchResponse {
  /** The drafts that were not written, with what the account holds; null for an emptied one. */
  held: Record<string, unknown>;
}

/** GET /api/me/background-image. */
export interface BackgroundImageResponse {
  /** A PNG / JPEG / WebP data URL, or null when the account holds no image. */
  image: string | null;
  imageId: string | null;
}

/** PUT /api/me/background-image: the image to keep, or null to remove it. */
export interface BackgroundImageRequest {
  image: string | null;
}

/** PUT /api/me/background-image's answer: the id the image is now known by (null once removed). */
export interface BackgroundImagePutResponse {
  imageId: string | null;
}

/** GET /api/me/fonts: the font files the account keeps, the oldest first. */
export interface UserFontsResponse {
  fonts: StoredFont[];
}

/** POST /api/me/fonts?name=…, the file as the body: the font as it is kept. */
export interface UserFontResponse {
  font: StoredFont;
}

/**
 * PUT /api/me/profile — a patch, not a replacement: an absent field keeps what is stored,
 * `null` clears it, a string sets it. A body naming neither field is a 400, since it can only
 * be a mistake.
 */
export interface UpdateProfileRequest {
  displayName?: string | null;
  avatar?: string | null;
}

export interface UpdateProfileResponse {
  user: UserInfo;
}

export interface PasswordChangeRequest {
  /** Omitted only by a "desktop" or "setup" session (see {@link MeResponse.sessionVia}); required otherwise. */
  oldPassword?: string;
  /** At least 8 characters. */
  newPassword: string;
}

/**
 * Upload limits as the web app sees them: whole MB, the same unit the admin form uses, so the
 * number in the error message is the number the admin typed.
 */
export interface UploadLimits {
  /** Per-file cap for composer file attachments. */
  attachmentMaxMb: number;
  /** Per-message total of decoded attachment bytes. */
  attachmentTotalMb: number;
  /** Per-message file count. Fixed server-side, not admin-settable. */
  attachmentMaxCount: number;
  /**
   * Per-image cap for images that ride the conversation inline. Fixed server-side and
   * deliberately far below the attachment cap — an inline image enters the conversation and the
   * Trace, where its size is paid again on every history page and every resume.
   */
  imageMaxMb: number;
  /** Per-message image count. Fixed server-side, not admin-settable. */
  imageMaxCount: number;
  /**
   * The range the two admin-settable limits may be set to. Carried here so the admin form states
   * the real bounds without compiling its own copy of them — the server is the only place that
   * decides how large an upload it can survive.
   */
  attachmentLimitMinMb: number;
  attachmentLimitMaxMb: number;
}

/** GET /api/me. */
export interface MeResponse {
  user: UserInfo;
  /**
   * Whether Workspace HTML previews open on a separate origin (the loopback
   * counterpart of the App host, or PENGUIN_PREVIEW_ORIGIN when set). False means this
   * deployment has no usable preview origin —
   * the App is reached on something other than a loopback name and
   * PENGUIN_PREVIEW_ORIGIN is unset — so previews fall back to the same-origin sandbox,
   * where `localStorage`, cookies and third-party embeds do not work. Computed per
   * request, since it depends on the host the caller is using.
   */
  previewIsolated: boolean;
  /**
   * How THIS session was established. The server never says who started it — the desktop
   * shell, `penguin server|web` and a launchd job all run the same server — so this is the one
   * fact the page reads to know it is the desktop app's window: "desktop" is a session the shell
   * minted into the data root for its own window (see the desktop package's desktop-session.ts),
   * whoever started the server it talks to. "setup" was claimed through the
   * first-login link on a server whose admin password has never been set. Both may set a
   * password without the old one (it is random and was never shown); only "desktop" opens
   * desktop-only routes. "remote" is the one-hour session Penguin Remote exchanged the local
   * API token for; it counts as the person's sign-in. "token" marks the local API token itself,
   * sent as a Bearer header; it cannot perform writes requiring a person's sign-in.
   */
  sessionVia: "password" | "desktop" | "setup" | "remote" | "token";
  /**
   * The upload limits currently in force, so the composer can refuse an oversize pick before
   * reading it and can name the real number in the message. They are admin-settable and ride
   * `/api/me` rather than `/api/admin/settings` because every user's composer needs them, not
   * just an admin's.
   */
  uploadLimits: UploadLimits;
  /**
   * Whether company mode is enabled server-wide (the admin switch in server settings, default
   * on). Off hides the mode switch in every client and 404s every organization route; the
   * user's own preference (`UiPrefs.companyMode`) only hides the switch for that user.
   */
  companyMode: boolean;
}

/**
 * A ui_prefs key a module owns: it is written only through that module's own route — which
 * checks what the user may choose, or tells other windows — so a plain prefs write naming it is
 * refused 400 `bad_request` with `message`, and nothing of that write is stored.
 */
export interface OwnedPref {
  key: string;
  /** The refusal's message: name the route that does write the key. */
  message: string;
}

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

/** What this route group reaches — bound by its module (the server's src/modules). */
export interface MeRouteDeps {
  authService: Auth;
  config: Pick<Config, "host" | "port" | "previewOrigin" | "trustProxy">;
  prefsRepo: UiPrefsStore;
  draftsRepo: UserDraftsStore;
  backgroundImages: BackgroundImageStore;
  fonts: UserFontsStore;
  serverSettingsRepo: Settings;
  /** The `users` table itself, for the one route that writes a column no service owns (PUT /api/me/profile). */
  usersRepo: Users;
  /** The ui_prefs keys other modules own (`MeRoutes.ownedPrefs`): PUT /prefs refuses them. */
  ownedPrefs?: readonly OwnedPref[];
  // ----- Cross-domain values, injected by the server's component (see the file header):
  /** The workspace domain's draft-shortcut validator: the one prefs key holding user-authored text. */
  validateDraftShortcuts: (value: unknown) => DraftShortcut[];
  /** The setting domain's keybinding validator. */
  validateKeybindings: (value: unknown) => StoredKeybindings;
  /** The workspace domain's drafts parser and the account's bounds on them. */
  parseDraftsPatch: (body: Record<string, unknown>) => readonly DraftWrite[];
  draftsMaxCount: number;
  draftsMaxTotalChars: number;
  /** Tells the user's open pages which drafts have changed; the values are what is stored now. */
  announceDrafts?: (userId: string, changed: readonly StoredDraft[]) => void;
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
 * A background image the Web App can lay under its pages: the same shape its own reader accepts
 * (`isBackgroundImage` in the UI package), padding only at the end.
 */
const BACKGROUND_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** Whether the bytes begin as a file of the type the data URL names does. */
function beginsAs(type: string, base64: string): boolean {
  const head = Buffer.from(base64.slice(0, 16), "base64");
  if (type === "png") return head.subarray(0, 8).toString("latin1") === "\x89PNG\r\n\x1a\n";
  if (type === "jpeg") return head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  return head.toString("latin1", 0, 4) === "RIFF" && head.toString("latin1", 8, 12) === "WEBP";
}

/** The stored form of a background image, or a 400 naming what is wrong with it. */
function parseBackgroundImage(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== "string") throw badRequest("image must be a string or null.");
  // Length first: the pattern below is linear in the input, and a caller may send megabytes.
  if (raw.length > BACKGROUND_IMAGE_MAX_CHARS) {
    throw badRequest(`image must be at most ${BACKGROUND_IMAGE_MAX_CHARS} characters.`);
  }
  const type = BACKGROUND_DATA_URL.exec(raw)?.[1];
  if (type === undefined || !beginsAs(type, raw.slice(raw.indexOf(",") + 1))) {
    throw badRequest(
      "image must be a base64 data URL of type image/png, image/jpeg or image/webp.",
    );
  }
  return raw;
}

/** An image's id: a digest of its bytes, so storing the same image again changes nothing a browser compares. */
function backgroundImageId(image: string): string {
  return createHash("sha256").update(image).digest("base64url").slice(0, 22);
}

/** The stored prefs document; a corrupted one reads as empty, as GET has always read it. */
function readPrefs(store: UiPrefsStore, userId: string): UiPrefs {
  const raw = store.get(userId);
  if (raw === null) return {};
  try {
    return JSON.parse(raw) as UiPrefs;
  } catch {
    return {};
  }
}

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
    return c.json({
      user: toUserInfo(c.var.user),
      previewIsolated: target !== null,
      sessionVia: c.var.sessionVia,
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
    const desktopSession = c.var.sessionVia === "desktop";
    const setupSession = c.var.sessionVia === "setup";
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

  app.get("/prefs", (c) => {
    return c.json({ prefs: readPrefs(deps.prefsRepo, c.var.user.userId) } satisfies PrefsResponse);
  });

  // PATCH semantics: the request body is **shallow-merged** into existing prefs, not a
  // full replace. prefs has several independent writers (lastProjectId /
  // credentialGuideSeen, etc., each writing their own field); a full replace would wipe
  // out each other's fields — e.g. writing lastProjectId when switching Projects would
  // clear credentialGuideSeen, breaking the "show onboarding once ever" guarantee.
  app.put("/prefs", async (c) => {
    const body = await readJson(c);
    // The one known key whose value is text the user wrote, so the one that needs a bound here:
    // everything else in ui_prefs is a flag or an id, and the store itself has no schema to lean
    // on. Validated (and normalized) before the merge, so a rejected write stores nothing.
    if (body.draftShortcuts !== undefined) {
      body.draftShortcuts = deps.validateDraftShortcuts(body.draftShortcuts);
    }
    if (body.keybindings !== undefined) {
      body.keybindings = deps.validateKeybindings(body.keybindings);
    }
    // A key another module owns has its own route, which a plain prefs write would skip.
    for (const owned of deps.ownedPrefs ?? []) {
      if (Object.hasOwn(body, owned.key)) throw badRequest(owned.message);
    }
    // Names the image the background route stored; written anywhere else it would name an
    // image the account does not hold, and every browser would keep asking for it.
    if (body.backgroundImageId !== undefined) {
      throw badRequest("backgroundImageId is set by PUT /api/me/background-image, not the prefs.");
    }
    // Checked, and pruned of Projects that are gone, by its own route; written here it would be
    // neither.
    if (body.appCenterLayouts !== undefined) {
      throw badRequest(
        "appCenterLayouts is set by PUT /api/projects/:projectId/app-center/layout, not the prefs.",
      );
    }
    validateAccountSettings(body);
    const merged = { ...readPrefs(deps.prefsRepo, c.var.user.userId), ...(body as UiPrefs) };
    deps.prefsRepo.set(c.var.user.userId, JSON.stringify(merged));
    return c.json({ prefs: merged } satisfies PrefsResponse);
  });

  /**
   * The custom background image. The id goes into ui_prefs in the same request, so the prefs a
   * browser reads at load already say whether its cached image is the account's.
   */
  app.get("/background-image", (c) => {
    const stored = deps.backgroundImages.get(c.var.user.userId);
    return c.json({
      image: stored?.image ?? null,
      imageId: stored?.imageId ?? null,
    } satisfies BackgroundImageResponse);
  });

  app.put("/background-image", async (c) => {
    const body = await readJson(c);
    if (body.image === undefined)
      throw badRequest("Request body must name image (null removes it).");
    const image = parseBackgroundImage(body.image);
    const userId = c.var.user.userId;
    let imageId: string | null = null;
    if (image === null) {
      deps.backgroundImages.clear(userId);
    } else {
      imageId = backgroundImageId(image);
      deps.backgroundImages.set(userId, { image, imageId });
    }
    const prefs = { ...readPrefs(deps.prefsRepo, userId), backgroundImageId: imageId };
    deps.prefsRepo.set(userId, JSON.stringify(prefs));
    return c.json({ imageId } satisfies BackgroundImagePutResponse);
  });

  app.get("/fonts", (c) =>
    c.json({ fonts: deps.fonts.list(c.var.user.userId) } satisfies UserFontsResponse),
  );

  /**
   * Keeps a font file: a person's own bytes, so what they are is read from them (font-file.ts),
   * never taken from a name or a type the request gives.
   */
  app.post("/fonts", async (c) => {
    const tooLarge = (message: string) => new HttpError(413, "payload_too_large", message);
    const limit = `A font file may be at most ${FONT_MAX_BYTES / 1024 / 1024} MiB.`;
    if (Number(c.req.header("content-length") ?? 0) > FONT_MAX_BYTES) throw tooLarge(limit);
    const bytes = Buffer.from(await c.req.arrayBuffer());
    if (bytes.length > FONT_MAX_BYTES) throw tooLarge(limit);
    const facts = await readFontFile(bytes);
    if (facts === null) throw badRequest("The file is not a TTF, OTF or WOFF2 font.");
    if (facts.restricted) {
      throw new HttpError(
        403,
        "font_restricted",
        "The font's maker does not allow the file to be passed on, so the server does not keep it.",
      );
    }
    const userId = c.var.user.userId;
    const id = createHash("sha256").update(bytes).digest("base64url").slice(0, 22);
    const kept = deps.fonts.list(userId);
    const same = kept.find((font) => font.id === id);
    if (same !== undefined) return c.json({ font: same } satisfies UserFontResponse);
    if (kept.reduce((sum, font) => sum + font.size, bytes.length) > FONTS_MAX_BYTES) {
      throw tooLarge(`An account's fonts may be at most ${FONTS_MAX_BYTES / 1024 / 1024} MiB.`);
    }
    const fileName = (c.req.query("name") ?? "").replace(/\.(ttf|otf|woff2)$/i, "");
    const font: StoredFont = {
      id,
      // No character a style sheet's string would need escaped: the name stands in one.
      name: fontName((facts.family || fileName).replace(/["\\<>]/g, "")) || "Font",
      format: facts.format,
      weight: facts.weight,
      italic: facts.italic,
      variable: facts.variable,
      size: bytes.length,
    };
    deps.fonts.add(userId, font, bytes);
    return c.json({ font } satisfies UserFontResponse, 201);
  });

  /** One file, to the account that keeps it. Its id is its content's, so a browser asks once. */
  app.get("/fonts/:id", (c) => {
    const file = deps.fonts.file(c.var.user.userId, c.req.param("id"));
    if (file === null) throw new HttpError(404, "not_found", "The account keeps no such font.");
    return new Response(new Uint8Array(file.bytes), {
      headers: {
        "Content-Type": `font/${file.format}`,
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "Cache-Control": "private, max-age=31536000, immutable",
      },
    });
  });

  app.delete("/fonts/:id", (c) => {
    deps.fonts.remove(c.var.user.userId, c.req.param("id"));
    return c.body(null, 204);
  });

  /** Every draft the account keeps. A row whose JSON no longer parses is left out, not served broken. */
  app.get("/drafts", (c) => {
    const drafts: Record<string, unknown> = {};
    const emptied: string[] = [];
    const only = c.req.query("key");
    for (const row of deps.draftsRepo.list(c.var.user.userId)) {
      if (only !== undefined && row.key !== only) continue;
      if (row.valueJson === null) {
        emptied.push(row.key);
        continue;
      }
      try {
        drafts[row.key] = JSON.parse(row.valueJson) as unknown;
      } catch {
        // Never written by this route (it stores JSON.stringify's output): a hand-edited row.
      }
    }
    return c.json({ drafts, emptied } satisfies DraftsResponse);
  });

  /** Writes and removes drafts together; past the account's bound, its oldest other drafts go. */
  app.patch("/drafts", async (c) => {
    const body = await readJson(c);
    const { userId } = c.var.user;
    const { changed, held } = deps.draftsRepo.apply(userId, deps.parseDraftsPatch(body), {
      maxCount: deps.draftsMaxCount,
      maxChars: deps.draftsMaxTotalChars,
    });
    if (changed.length > 0) deps.announceDrafts?.(userId, changed);
    if (body.known === undefined) return c.body(null, 204);
    const parsed = (json: string | null): unknown => (json === null ? null : JSON.parse(json));
    return c.json({
      held: Object.fromEntries(held.map(({ key, valueJson }) => [key, parsed(valueJson)])),
    } satisfies DraftsPatchResponse);
  });

  return app;
}
