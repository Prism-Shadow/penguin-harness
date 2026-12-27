import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Live onboarding progress state exposed to the Onboarding UI over authenticated `/api/onboarding/*`. */
export interface OnboardingStatus {
  phase: "installing" | "error" | "booting" | "ready";
  fetched: number;
  total: number;
  name: string;
  registry: string;
  homePath: string;
  error?: string;
  failedAt?: "installing" | "booting";
}

/** Controller provided by the server installer to drive live Onboarding status and retries. */
export interface OnboardingController {
  getStatus(): OnboardingStatus;
  requestRetry(): Promise<boolean> | boolean;
}

/** Minimal structural Hono router surface so `plugins/onboarding` needs zero runtime deps. */
export interface OnboardingRouterLike {
  get(
    path: string,
    handler: (c: {
      header(name: string, value: string): void;
      json(body: unknown, status?: number): Response;
      html(body: string): Response;
    }) => Response | Promise<Response>,
  ): unknown;
  post(
    path: string,
    handler: (c: {
      header(name: string, value: string): void;
      json(body: unknown, status?: number): Response;
    }) => Response | Promise<Response>,
  ): unknown;
}

/** Minimal structural shape matching `LoadedPlugin` without importing host packages. */
export interface OnboardingRuntimePlugin {
  readonly specifier: string;
  readonly modules: ReadonlyArray<{
    readonly manifest: unknown;
    create(): {
      readonly api: Record<string, unknown>;
      readonly bind: Record<string, unknown>;
    };
  }>;
  readonly replaces: readonly [];
}

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ONBOARDING_HTML_PATH = path.join(
  PLUGIN_ROOT,
  "workbenches",
  "onboarding",
  "ui",
  "index.html",
);

/**
 * Builds the runtime plugin mounted into `CorePlatformModule` while packages install:
 * - `GET /api/onboarding/status` & `POST /api/onboarding/retry` behind Harness's real `auth: "user"` gate
 * - `GET /` serving `workbenches/onboarding/ui/index.html` while installation is active
 *
 * Omitted automatically when `reassemble()` promotes to full `PlatformModule`.
 */
export function createOnboardingRuntimePlugin(
  controller: OnboardingController,
  createRouter: () => OnboardingRouterLike,
  parseManifest: (raw: unknown) => unknown,
): OnboardingRuntimePlugin {
  const html = fs.readFileSync(ONBOARDING_HTML_PATH, "utf8");
  const mod = {
    manifest: parseManifest({
      name: "OnboardingRuntimeRoutes",
      requires: {},
      provides: {},
      contributes: {
        "HttpModule.routes": [
          { id: "OnboardingRuntimeRoutes.api", prefix: "/api/onboarding", auth: "user", order: 50 },
          { id: "OnboardingRuntimeRoutes.page", prefix: "/", auth: "none", order: 950 },
        ],
      },
      children: [],
    }),
    create() {
      const api = createRouter();
      api.get("/status", (c) => {
        c.header("cache-control", "no-store");
        return c.json(controller.getStatus());
      });
      api.post("/retry", async (c) => {
        const status = controller.getStatus();
        if (status.phase !== "error") {
          return c.json({ error: "not_in_error_state" }, 409);
        }
        const accepted = await controller.requestRetry();
        return c.json({ ok: accepted }, accepted ? 202 : 409);
      });

      const page = createRouter();
      page.get("/", (c) => {
        c.header("cache-control", "no-store");
        return c.html(html);
      });

      return {
        api: {},
        bind: {
          "OnboardingRuntimeRoutes.api": api,
          "OnboardingRuntimeRoutes.page": page,
        },
      };
    },
  };

  return {
    specifier: "@penguinharness/onboarding",
    modules: [mod],
    replaces: [],
  };
}
