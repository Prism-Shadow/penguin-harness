/**
 * Browser-safe wire DTOs and shared constants for `@prismshadow/penguin-library-auth`.
 */

import type { UserInfo } from "@prismshadow/penguin-library-principal/types";
import type { FontFormat } from "./font-facts.js";

/** The cap enforced for a background image, in characters of the data URL. */
export const BACKGROUND_IMAGE_MAX_CHARS = 1024 * 1024;

/** The custom background's display settings, as the Web App stores them. */
export interface BackgroundSettingsDto {
  /** 0–100: how much of the page colour shows through the image. */
  transparency: number;
  mode: string;
  position: string;
  /** Which picture shows: "own" (also when absent), "none", or one of the app's by name. */
  picture?: string;
}

/** A font of the user's own for one kind of text: a file the account keeps, or an installed one. */
export interface OwnFontDto {
  /** What the font is called; an installed one is found by it. */
  name: string;
  /** The file's id; absent for an installed font. */
  file?: string;
  /** The bold cut: another file's id, or the installed cut's full name. */
  bold?: string;
  /** One file with every weight. */
  variable?: boolean;
  /** 88–114: per cent of its drawn size, so its letters stand as high as the theme's. */
  scale: number;
}

/** The user's own fonts, by the kind of text each is chosen for. */
export type OwnFontsDto = Partial<Record<"latin" | "cjk" | "mono", OwnFontDto>>;

/** A theme of the user's own: a base theme and the few values that differ from it. No style sheet. */
export interface OwnThemeDto {
  id: string;
  name: string;
  /** The theme everything not said here comes from. */
  base: string;
  light: OwnThemeColorsDto;
  dark: OwnThemeColorsDto;
  /** 0-20 px: a card's corner, by which the others go. */
  radius?: number;
  spacing?: "compact" | "roomy";
  fonts?: OwnFontsDto;
}

export type OwnThemeColorsDto = Partial<Record<"accent" | "main" | "sidebar" | "text", string>>;

/** A font file a user brought, without its bytes. */
export interface StoredFont {
  /** A digest of the file. */
  id: string;
  name: string;
  format: FontFormat;
  weight: number;
  italic: boolean;
  /** One file with every weight. */
  variable: boolean;
  /** The file's bytes. */
  size: number;
}

/** POST /api/auth/login's body. */
export interface AuthLoginRequest {
  userId: string;
  password: string;
}

/** POST /api/auth/login. */
export interface AuthResponse {
  user: UserInfo;
}

/** A group balance pinned beside the user name: which Project's key reads which group's balance. */
export interface PinnedBalance {
  projectId: string;
  provider: string;
}

/** GET /api/me/drafts: every draft the account keeps, by key, as the JSON each was written with. */
export interface DraftsResponse {
  drafts: Record<string, unknown>;
}

/**
 * PATCH /api/me/drafts: drafts to write, by key; `null` removes one. Applied together. When the
 * account then holds more than its bound, its least recently written drafts outside this patch
 * are dropped.
 */
export interface DraftsPatchRequest {
  drafts: Record<string, unknown>;
  /**
   * The browser that writes. A New chat draft (`chat:<projectId>`) is stored with it and with a
   * revision, `rev`; while the account holds another browser's words there, they stay, unless
   * `read` names their revision.
   */
  browser?: string;
  /** By key, the revision of another browser's draft that this one has read. */
  read?: Record<string, string>;
}

/** PATCH /api/me/drafts's answer. */
export interface DraftsPatchResponse {
  /** The drafts not written, since another browser's words stand there. */
  kept: string[];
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
