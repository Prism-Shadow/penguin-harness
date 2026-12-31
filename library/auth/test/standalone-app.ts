/**
 * Standalone auth-domain test harness: the auth routes mounted the way the server's
 * HttpModule assembles them, over a wired AuthService and a real SQLite database — no
 * server host, no createTestApp.
 *
 * Migrated tests (from packages/server/test/) mount, in the server's own order
 * (http/app.ts assemble): onError(handleError), the origin guards on /api/*, then the
 * two groups — /api/auth ungated, /api/me behind the real authMiddleware. The server-side
 * middlewares a migrated test never asserts on (the error recorder, the body limit, the
 * JSON compression/validators) are left out; the server's own assembly keeps covering them.
 *
 * Cross-domain values arrive exactly as the server's MeRoutes component injects them:
 * the real setting-domain repos and validators, the real workspace draft validators and
 * bounds, and a null preview-target resolver (the migrated tests never assert
 * previewIsolated).
 */
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { wire } from "@prismshadow/penguin-core/kernel";
import { openDatabase } from "@prismshadow/penguin-library-db";
import { SETTINGS_SCHEMA } from "@prismshadow/penguin-library-setting";
import { AUTH_SCHEMA } from "../src/schema.js";
import { handleError } from "@prismshadow/penguin-library-http/errors";
import type { Config } from "@prismshadow/penguin-library-http/host-ports";
import { originRule } from "@prismshadow/penguin-library-http/public-origin";
import {
  authMiddleware,
  jsonOnlyWrites,
  sameOriginWrites,
} from "@prismshadow/penguin-library-auth/middleware";
import type { AppEnv } from "@prismshadow/penguin-library-auth/middleware";
import { authRoutes } from "../src/auth-routes.js";
import { meRoutes } from "../src/me-routes.js";
import { AuthService } from "../src/service.js";
import { AuthenticatorService } from "../src/authenticator.js";
import { PasswordFactor } from "../src/factors/password.js";
import { newAuthRuntimeState } from "../src/runtime-state.js";
import { UsersRepo } from "@prismshadow/penguin-library-principal";
import { AuthSessionsRepo } from "../src/repos/auth-sessions.js";
import { UserDraftsRepo } from "../src/repos/user-drafts.js";
import { BackgroundImagesRepo } from "../src/repos/background-images.js";
import { UserFontsRepo } from "../src/repos/user-fonts.js";
import { hashPassword } from "../src/password.js";
import { makeTempRoot, removeTempRoot, TEST_PASSWORD_HASH_COST } from "./helpers.js";
import { UiPrefsRepo } from "@prismshadow/penguin-library-setting/repos/ui-prefs";
import { ServerSettingsRepo } from "@prismshadow/penguin-library-setting/repos/server-settings";
import { validateKeybindings } from "@prismshadow/penguin-library-setting/keybindings";
import {
  INLINE_IMAGE_MAX_MB,
  MAX_ATTACHMENT_COUNT,
  MAX_ATTACHMENT_MB,
  MIN_ATTACHMENT_MB,
} from "@prismshadow/penguin-library-setting/attachment-limits";
import {
  DRAFTS_MAX_COUNT,
  DRAFTS_MAX_TOTAL_CHARS,
  newChatWrites,
  parseDraftsPatch,
} from "@prismshadow/penguin-library-workspace/user-drafts";
import { validateDraftShortcuts } from "@prismshadow/penguin-library-workspace/draft-shortcuts";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Fixed seeded-admin password injected into every test app (in production the seed generates a random one). */
export const TEST_ADMIN_PASSWORD = "penguin-0000";

/** The config slice the routes and services read, as a plain object (the server's testConfig does the same). */
export interface AuthTestConfig {
  root: string;
  host: string;
  port: number;
  previewOrigin: string | null;
  trustProxy: boolean;
  /** Always null, as the server's config has it (originRule still reads it on older layers). */
  desktopToken: null;
  seedAdminPassword: string | null;
  authSessionTtlMs: number;
  authSessionRenewMs: number;
}

/** The config object satisfies the auth service's AuthConfig and the routes' Config picks. */
export type AuthTestConfigCapability = AuthTestConfig &
  Pick<Config, "host" | "port" | "previewOrigin" | "trustProxy">;

export interface AuthTestAppOptions {
  /** Frozen clock (the sweeping/renewal/backoff cases move `now` by closing over a mutable). */
  now?: () => Date;
  /** Config overrides merged onto the defaults (e.g. `seedAdminPassword: null`, session TTLs). */
  config?: Partial<AuthTestConfig>;
  /**
   * Keep the database in a file under the data root (`<root>/web.db`) instead of in
   * memory, so a later app can boot on the same database as the next process would.
   */
  durableDatabase?: boolean;
  /**
   * An existing data root to boot on (restart scenarios: several boots share one root).
   * The caller owns removing a root it passed in; a root the harness created itself is
   * removed by {@link AuthTestApp.cleanup}.
   */
  root?: string;
}

export interface AuthTestApp {
  app: Hono<AppEnv>;
  db: DatabaseSync;
  config: AuthTestConfigCapability;
  authService: AuthService;
  authenticator: AuthenticatorService;
  root: string;
  /** Initial password of the seeded admin (null when seeding generated a random one). */
  adminPassword: string | null;
  /** Closes the database. A durable app's root is the caller's to remove. */
  cleanup(): Promise<void>;
}

/**
 * Boots one auth-domain app on a fresh (or given) data root and seeds its admin — the
 * standalone counterpart of the server suite's createTestApp, scaled to this domain.
 */
export async function createAuthTestApp(options: AuthTestAppOptions = {}): Promise<AuthTestApp> {
  const ownRoot = options.root === undefined;
  const root = options.root ?? (await makeTempRoot());
  const config: AuthTestConfigCapability = {
    root,
    host: "127.0.0.1",
    // Nothing listens in tests, but keep the value realistic (the server suite's own note).
    port: 7364,
    previewOrigin: null,
    trustProxy: false,
    desktopToken: null,
    seedAdminPassword: TEST_ADMIN_PASSWORD,
    authSessionTtlMs: 30 * DAY_MS,
    authSessionRenewMs: 29 * DAY_MS,
    ...options.config,
  };
  const db = openDatabase(
    options.durableDatabase === true ? path.join(root, "web.db") : ":memory:",
    [AUTH_SCHEMA, SETTINGS_SCHEMA],
  );

  const users = wire(UsersRepo, { db });
  const authSessions = wire(AuthSessionsRepo, { db });
  const prefsRepo = wire(UiPrefsRepo, { db });
  const draftsRepo = wire(UserDraftsRepo, { db });
  const backgroundImages = wire(BackgroundImagesRepo, { db });
  const fonts = wire(UserFontsRepo, { db });
  const serverSettingsRepo = wire(ServerSettingsRepo, { db });
  const clock = { now: options.now ?? (() => new Date()) };

  const state = newAuthRuntimeState();
  const hasher = { hash: (password: string) => hashPassword(password, TEST_PASSWORD_HASH_COST) };
  const passwordFactor = wire(PasswordFactor, { users, hasher, clock });
  const authenticator = wire(AuthenticatorService, {
    authSessions,
    users,
    state,
    config,
    clock,
  });
  authenticator.setup({
    contributions: { factors: [{ id: "password", from: "test", data: {}, code: passwordFactor }] },
  });
  const authService = wire(AuthService, {
    users,
    authSessions,
    authenticator,
    passwordThrottle: passwordFactor,
    state,
    provisioner: { provisionInitialProject: async () => {} },
    config,
    clock,
    hasher,
  });

  const app = new Hono<AppEnv>();
  app.onError(handleError);
  const origins = originRule(config);
  app.use("/api/*", sameOriginWrites(origins));
  app.use("/api/*", jsonOnlyWrites(origins));

  app.route("/api/auth", authRoutes({ authService, authenticator, config }));

  const meGated = new Hono<AppEnv>();
  meGated.use("*", authMiddleware(authenticator, config.trustProxy));
  meGated.route(
    "/",
    meRoutes({
      authService,
      config,
      prefsRepo,
      draftsRepo,
      backgroundImages,
      fonts,
      serverSettingsRepo,
      usersRepo: users,
      validateDraftShortcuts,
      validateKeybindings,
      parseDraftsPatch,
      newChatWrites,
      draftsMaxCount: DRAFTS_MAX_COUNT,
      draftsMaxTotalChars: DRAFTS_MAX_TOTAL_CHARS,
      fixedUploadLimits: {
        attachmentMaxCount: MAX_ATTACHMENT_COUNT,
        imageMaxMb: INLINE_IMAGE_MAX_MB,
        imageMaxCount: 20,
        attachmentLimitMinMb: MIN_ATTACHMENT_MB,
        attachmentLimitMaxMb: MAX_ATTACHMENT_MB,
      },
      resolvePreviewTarget: () => null,
    }),
  );
  app.route("/api/me", meGated);

  // The seed hashes and discards; tests know the password only because the config injects it.
  await authService.seedAdmin();

  return {
    app,
    db,
    config,
    authService,
    authenticator,
    root,
    adminPassword: config.seedAdminPassword,
    /** Closes the database; a root the harness created is removed with it. */
    cleanup: async () => {
      db.close();
      if (ownRoot) await removeTempRoot(root).catch(() => {});
    },
  };
}
