/**
 * Current-user routes: GET /api/me, PUT /api/me/password, PUT /api/me/profile,
 * GET|PUT /api/me/prefs, GET|PATCH /api/me/drafts, GET|PUT /api/me/background-image.
 *
 * The group moved to the auth domain library
 * (@prismshadow/penguin-library-auth/me-routes, services+routes restack S14) — it speaks
 * the library's vocabulary and structural ports, and its cross-domain values (the workspace
 * validators and bounds, the setting domain's keybinding validator and attachment caps, and
 * the server's preview-target resolver) arrive injected on `MeRouteDeps`. This file keeps
 * the @Component that binds the group into the platform tree (it reaches the HMR layer's
 * `Config` and `Desktop` capability handles, which a library cannot name) and does that
 * wiring, then re-exports the moved shapes for the server's own import paths.
 */
import { Hono } from "hono";
import { Bind, Component, Use } from "@prismshadow/penguin-core/kernel";
import type { ClassCtx } from "@prismshadow/penguin-core/kernel";
import type { ScopeNodes } from "@prismshadow/penguin-library-scope";
import type { SessionIndex } from "@prismshadow/penguin-library-session";
import { Config, Desktop } from "../../hmr/capabilities.js";
import {
  INLINE_IMAGE_MAX_MB,
  MAX_ATTACHMENT_COUNT,
  MAX_ATTACHMENT_MB,
  MIN_ATTACHMENT_MB,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import { validateKeybindings } from "@prismshadow/penguin-library-setting/keybindings";
import {
  DRAFTS_MAX_COUNT,
  DRAFTS_MAX_TOTAL_CHARS,
  parseDraftsPatch,
} from "@prismshadow/penguin-library-workspace/user-drafts";
import { validateDraftShortcuts } from "@prismshadow/penguin-library-workspace/draft-shortcuts";
import { resolvePreviewTarget } from "@prismshadow/penguin-library-platform/preview-token";
import type {
  Auth,
  Users,
  BackgroundImageStore,
  UserDraftsStore,
} from "@prismshadow/penguin-library-auth";
import type { DesktopService, Settings, UiPrefsStore } from "@prismshadow/penguin-library-setting";
import { meRoutes } from "@prismshadow/penguin-library-auth/me-routes";
import type { OwnedPref } from "@prismshadow/penguin-library-auth/me-routes";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";

export {
  meRoutes,
  BACKGROUND_IMAGE_MAX_CHARS,
  type MeResponse,
  type MeRouteDeps,
  type OwnedPref,
  type PrefsResponse,
  type DraftsResponse,
  type BackgroundImageResponse,
  type BackgroundImagePutResponse,
  type UpdateProfileRequest,
  type UpdateProfileResponse,
  type UploadLimits,
  type UiPrefs,
} from "@prismshadow/penguin-library-auth/me-routes";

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
  @Use() private readonly desktop!: Desktop;
  @Use() private readonly auth!: Auth;
  @Use() private readonly prefs!: UiPrefsStore;
  @Use() private readonly drafts!: UserDraftsStore;
  @Use() private readonly scopeNodes!: ScopeNodes;
  @Use() private readonly sessions!: SessionIndex;
  @Use() private readonly backgroundImages!: BackgroundImageStore;
  @Use() private readonly settings!: Settings;
  @Use() private readonly users!: Users;
  @Bind("MeRoutes.routes") routes!: Hono<AppEnv>;
  setup({ contributions }: ClassCtx) {
    const ownedPrefs = (contributions.ownedPrefs ?? []).map((c) => ({
      key: c.data.key as string,
      message: c.data.message as string,
    }));
    this.routes = meRoutes({
      authService: this.auth,
      config: this.config,
      desktop: this.desktop.current() as DesktopService | null,
      prefsRepo: this.prefs,
      draftsRepo: this.drafts,
      backgroundImages: this.backgroundImages,
      serverSettingsRepo: this.settings,
      usersRepo: this.users,
      ownedPrefs,
      validateDraftShortcuts,
      validateKeybindings,
      parseDraftsPatch: (body) =>
        parseDraftsPatch(body).map(({ projectId, ...w }) => {
          const scopeId = projectId
            ? (this.scopeNodes.walk([{ kind: "project", id: projectId }])?.id ?? null)
            : w.sessionId
              ? (this.sessions.findById(w.sessionId)?.scopeId ?? null)
              : null;
          return { ...w, scopeId };
        }),
      draftsMaxCount: DRAFTS_MAX_COUNT,
      draftsMaxTotalChars: DRAFTS_MAX_TOTAL_CHARS,
      fixedUploadLimits: {
        attachmentMaxCount: MAX_ATTACHMENT_COUNT,
        imageMaxMb: INLINE_IMAGE_MAX_MB,
        attachmentLimitMinMb: MIN_ATTACHMENT_MB,
        attachmentLimitMaxMb: MAX_ATTACHMENT_MB,
      },
      resolvePreviewTarget,
    });
  }
}
