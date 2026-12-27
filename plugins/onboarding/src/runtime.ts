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

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ONBOARDING_HTML_PATH = path.join(
  PLUGIN_ROOT,
  "workbenches",
  "onboarding",
  "ui",
  "index.html",
);

export function createApplication(
  release: Pick<OnboardingStatus, "registry" | "homePath" | "total">,
  createRouter: () => OnboardingRouterLike,
  parseManifest: (raw: unknown) => unknown,
) {
  let state: OnboardingStatus = { ...release, name: "", phase: "installing", fetched: 0 };
  let retry: (() => void) | undefined;
  let closed = false;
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
        return c.json(state);
      });
      api.post("/retry", (c) => {
        if (!retry) return c.json({ ok: false }, 409);
        retry();
        retry = undefined;
        return c.json({ ok: true }, 202);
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
    plugin: { specifier: "@penguinharness/onboarding", modules: [mod], replaces: [] },
    async step(name: string | null, work: () => Promise<void>) {
      const phase = name ? "installing" : "booting";
      const fetched = state.fetched + 1;
      while (!closed) {
        state = { ...release, name: name || "PenguinHarness", phase, fetched };
        try {
          await work();
          return;
        } catch (err) {
          if (closed) return;
          state = { ...state, phase: "error", failedAt: phase, error: String(err) };
          await new Promise<void>((resolve) => {
            retry = resolve;
          });
        }
      }
    },
    close() {
      closed = true;
      retry?.();
    },
  };
}
