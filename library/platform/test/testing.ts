/**
 * Test module blueprint for `library/platform`.
 *
 * Contributes the platform runtime modules and the `CoreSessionLoaders` / `DefaultTitleGenerators`
 * minimal system-edge replacements (moved out of `packages/server/test/helpers.ts`).
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { NodeReplacement, TestEnricher } from "@prismshadow/penguin-testing";
import type { TitleNotifier } from "@prismshadow/penguin-library-session/runtime/title-generator";
import { AppInitializersHostModule } from "../src/app-initializers.js";
import { Scheduler } from "../src/scheduler.js";
import {
  CoreSessionLoaders,
  DefaultTitleGenerators,
  SessionsModule,
  type SessionLoader,
} from "../src/session-manager.js";

/** System-edge overrides accepted by {@link PlatformTestModule}. */
export interface PlatformTestOptions {
  /** Test double: session-manager's underlying loader (avoids the real LLM/SDK path). */
  loader?: SessionLoader;
  /** Test double: Session title generator (avoids real LLM requests). */
  titles?: TitleNotifier;
}

@Module()
export class PlatformTestModule {
  @Bind("default") readonly default: TestEnricher<PlatformTestOptions> = {
    domain: "library/platform",
    modules: [AppInitializersHostModule, SessionsModule, Scheduler],
    edgeReplacements: (opts) => {
      const out: NodeReplacement[] = [];
      if (opts.loader) {
        const loader = opts.loader;
        out.push([CoreSessionLoaders, { create: () => loader }]);
      }
      if (opts.titles) {
        const titles = opts.titles;
        out.push([DefaultTitleGenerators, { create: () => titles }]);
      }
      return out;
    },
  };
}
