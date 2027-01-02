/**
 * Current-user preferences and background-image routes:
 * GET|PUT /api/me/prefs, GET|PUT /api/me/background-image.
 *
 * ui_prefs is free-form JSON (theme / lastProjectId / credentialGuideSeen, etc.): GET reads
 * it whole, PUT shallow-merges (PATCH semantics) — several independent writers each write
 * their own fields without clobbering each other. Free-form does not mean unbounded: a key
 * carrying user-authored text is validated and capped on the way in (draftShortcuts,
 * keybindings).
 *
 * The full cross-domain UiPrefs DTO lives at the API facade (packages/server/src/api/types.ts);
 * this route group treats the stored JSON document as an open record and validates the keys it
 * owns or guards.
 *
 * The background image is kept apart in a table of its own: ui_prefs carries only its id,
 * which a browser compares with the image it has cached before asking for the image itself.
 */
import { createHash } from "node:crypto";
import { Hono } from "hono";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";
import { badRequest, readJson } from "@prismshadow/penguin-library-http/validate";
import { validateAccountSettings } from "./account-settings.js";
import { validateKeybindings } from "./keybindings.js";
import type { BackgroundImageStore, UiPrefsStore } from "./setting.js";
import {
  BACKGROUND_IMAGE_MAX_CHARS,
  type BackgroundImagePutResponse,
  type BackgroundImageRequest,
  type BackgroundImageResponse,
  type BackgroundSettingsDto,
  type PinnedBalance,
} from "./types.js";

export { BACKGROUND_IMAGE_MAX_CHARS };
export type {
  BackgroundImagePutResponse,
  BackgroundImageRequest,
  BackgroundImageResponse,
  BackgroundSettingsDto,
  PinnedBalance,
};

/** Free-form stored ui_prefs document (typed with cross-domain keys at the server API facade). */
export type AccountPrefs = Record<string, unknown>;

/** GET|PUT /api/me/prefs response shape. */
export interface AccountPrefsResponse {
  prefs: AccountPrefs;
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

export interface AccountPrefsRouteDeps {
  prefsRepo: UiPrefsStore;
  backgroundImages: BackgroundImageStore;
  /** The ui_prefs keys other modules own (`MeRoutes.ownedPrefs`): PUT /prefs refuses them. */
  ownedPrefs?: readonly OwnedPref[];
  /** The workspace domain's draft-shortcut validator: the one prefs key holding user-authored text. */
  validateDraftShortcuts: (value: unknown) => unknown;
}

/**
 * A background image the Web App can lay under its pages: the same shape its own reader accepts
 * (`isBackgroundImage` in the UI package), padding only at the end.
 */
const BACKGROUND_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

/** The stored form of a background image, or a 400 naming what is wrong with it. */
function parseBackgroundImage(raw: unknown): string | null {
  if (raw === null) return null;
  if (typeof raw !== "string") throw badRequest("image must be a string or null.");
  // Length first: the pattern below is linear in the input, and a caller may send megabytes.
  if (raw.length > BACKGROUND_IMAGE_MAX_CHARS) {
    throw badRequest(`image must be at most ${BACKGROUND_IMAGE_MAX_CHARS} characters.`);
  }
  if (!BACKGROUND_DATA_URL.test(raw)) {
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
function readPrefs(store: UiPrefsStore, userId: string): AccountPrefs {
  const raw = store.get(userId);
  if (raw === null) return {};
  try {
    return JSON.parse(raw) as AccountPrefs;
  } catch {
    return {};
  }
}

export function accountPrefsRoutes(deps: AccountPrefsRouteDeps): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.get("/prefs", (c) => {
    return c.json({
      prefs: readPrefs(deps.prefsRepo, c.var.user.userId),
    } satisfies AccountPrefsResponse);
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
      body.keybindings = validateKeybindings(body.keybindings);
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
    const merged: AccountPrefs = { ...readPrefs(deps.prefsRepo, c.var.user.userId), ...body };
    deps.prefsRepo.set(c.var.user.userId, JSON.stringify(merged));
    return c.json({ prefs: merged } satisfies AccountPrefsResponse);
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
    const prefs: AccountPrefs = {
      ...readPrefs(deps.prefsRepo, userId),
      backgroundImageId: imageId,
    };
    deps.prefsRepo.set(userId, JSON.stringify(prefs));
    return c.json({ imageId } satisfies BackgroundImagePutResponse);
  });

  return app;
}
