import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Component, parseManifest, type ModuleDef } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import type { LoadedPlugin } from "@prismshadow/penguin-library-plugin/host";

/** Live onboarding progress state exposed to the Onboarding UI over authenticated `/api/onboarding/*`. */
export interface OnboardingStatus {
  phase: "installing" | "error" | "booting" | "ready";
  fetched: number;
  total: number;
  name: string;
  registry: string;
  homePath: string;
  error?: string;
}

/** Controller provided by the CLI installer to drive live Onboarding status and retries. */
export interface OnboardingController {
  getStatus(): OnboardingStatus;
  requestRetry(): Promise<boolean> | boolean;
}

const PLUGIN_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ONBOARDING_HTML_PATH = path.join(PLUGIN_ROOT, "workbenches", "onboarding", "ui", "index.html");

/**
 * Standard Onboarding plugin manifest: declares the Onboarding Workbench (`workbenches/onboarding`).
 */
@Component({
  contributes: {
    "PluginLibraryModule.docs": [{ id: "onboarding.docs", path: "docs" }],
    "PluginLibraryModule.cards": [
      {
        id: "onboarding.card",
        title: "Onboarding",
        titleZh: "首次安装引导",
        descriptionZh: "首次启动引导工作台：拉取固定清单中的发行包，并在安装完成后切换到完整 Harness。",
        shortDescription: "First-launch installer workbench.",
        shortDescriptionZh: "首次启动安装引导工作台。",
        category: "utilities",
        preinstall: false,
        icon: "icon.svg",
      },
    ],
    "PluginLibraryModule.workbenches": [
      { id: "onboarding.workbench.onboarding", name: "onboarding", path: "workbenches/onboarding" },
    ],
  },
})
export class OnboardingPlugin {}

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

/**
 * Builds the runtime `LoadedPlugin` mounted into `PluginHost` during minimal-core bootstrap:
 * - `GET /api/onboarding/status` & `POST /api/onboarding/retry` behind Harness's real `auth: "user"` gate
 * - `GET /` serving `workbenches/onboarding/ui/index.html` while installation is active
 *
 * Cleared before `reassemble()` so full `packages/web` takes over `/` cleanly.
 */
export function createOnboardingRuntimePlugin(
  controller: OnboardingController,
  createRouter: () => OnboardingRouterLike,
): LoadedPlugin {
  const html = fs.readFileSync(ONBOARDING_HTML_PATH, "utf8");
  const mod: ModuleDef = {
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

export default { modules: [OnboardingPlugin] } satisfies Plugin;
