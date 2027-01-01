/**
 * Current-user routes: GET /api/me, PUT /api/me/password, PUT /api/me/profile,
 * GET|PUT /api/me/prefs, GET|PATCH /api/me/drafts, GET|PUT /api/me/background-image.
 *
 * Composes three domain route groups behind the user auth middleware at /api/me:
 * - @prismshadow/penguin-library-auth/me-routes (GET /, PUT /password, PUT /profile)
 * - @prismshadow/penguin-library-setting/account-prefs-routes (GET|PUT /prefs, GET|PUT /background-image)
 * - @prismshadow/penguin-library-workspace/drafts-routes (GET|PATCH /drafts)
 *
 * Re-exports the moved shapes so existing server import paths remain unchanged.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import { Config } from "../../hmr/capabilities.js";
import {
  INLINE_IMAGE_MAX_MB,
  MAX_ATTACHMENT_COUNT,
  MAX_IMAGE_COUNT,
  MAX_ATTACHMENT_MB,
  MIN_ATTACHMENT_MB,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import { draftsRoutes, type UserDraftsStore } from "@prismshadow/penguin-library-workspace";
import { validateDraftShortcuts } from "@prismshadow/penguin-library-workspace/draft-shortcuts";
import { resolvePreviewTarget } from "@prismshadow/penguin-library-platform/preview-token";
import type { Auth } from "@prismshadow/penguin-library-auth";
import type { Users } from "@prismshadow/penguin-library-principal";
import type {
  BackgroundImageStore,
  Settings,
  UiPrefsStore,
} from "@prismshadow/penguin-library-setting";
import {
  accountPrefsRoutes,
  type OwnedPref,
} from "@prismshadow/penguin-library-setting/account-prefs-routes";
import { meRoutes } from "@prismshadow/penguin-library-auth/me-routes";
import type { AppEnv } from "@prismshadow/penguin-library-auth/app-env";

export {
  meRoutes,
  type MeResponse,
  type MeRouteDeps,
  type UpdateProfileRequest,
  type UpdateProfileResponse,
  type UploadLimits,
} from "@prismshadow/penguin-library-auth/me-routes";
export {
  accountPrefsRoutes,
  BACKGROUND_IMAGE_MAX_CHARS,
  type AccountPrefsRouteDeps,
  type OwnedPref,
  type BackgroundImageResponse,
  type BackgroundImagePutResponse,
} from "@prismshadow/penguin-library-setting/account-prefs-routes";
export type { PrefsResponse, UiPrefs } from "../../api/types.js";
export type { DraftsResponse } from "@prismshadow/penguin-library-workspace/drafts";

/** The slots MeRoutes reads at setup: the ui_prefs keys the contributing modules own. */
export interface MeRoutesSlots {
  /** A ui_prefs key the contributing module owns. */
  ownedPrefs: OwnedPref;
}

@Component({
  contributes: {
    "HttpModule.routes": [
      {
        id: "MeRoutes.routes",
        prefix: "/api/me",
        auth: "user",
        order: 10,
      },
    ],
  },
})
export class MeRoutes {
  @Use() private readonly config!: Config;
  @Use() private readonly auth!: Auth;
  @Use() private readonly prefs!: UiPrefsStore;
  @Use() private readonly drafts!: UserDraftsStore;
  @Use() private readonly backgroundImages!: BackgroundImageStore;
  @Use() private readonly settings!: Settings;
  @Use() private readonly users!: Users;
  @Bind("MeRoutes.routes") routes!: Hono<AppEnv>;
  setup({ contributions }: ClassCtx) {
    const ownedPrefs = (contributions.ownedPrefs ?? []).map((c) => ({
      key: c.data.key as string,
      message: c.data.message as string,
    }));
    const app = meRoutes({
      authService: this.auth,
      config: this.config,
      serverSettingsRepo: this.settings,
      usersRepo: this.users,
      fixedUploadLimits: {
        attachmentMaxCount: MAX_ATTACHMENT_COUNT,
        imageMaxMb: INLINE_IMAGE_MAX_MB,
        imageMaxCount: MAX_IMAGE_COUNT,
        attachmentLimitMinMb: MIN_ATTACHMENT_MB,
        attachmentLimitMaxMb: MAX_ATTACHMENT_MB,
      },
      resolvePreviewTarget,
    });
    app.route(
      "/",
      accountPrefsRoutes({
        prefsRepo: this.prefs,
        backgroundImages: this.backgroundImages,
        ownedPrefs,
        validateDraftShortcuts,
      }),
    );
    app.route("/drafts", draftsRoutes({ draftsRepo: this.drafts }));
    this.routes = app;
  }
}
