/**
 * Layer 1 `@Module` test enricher for `library/scope`.
 *
 * Contributes the real zero-arg `@Module`/`@Component` classes (`ScopeSchema`,
 * `ServerIdentityModule`, `ScopeStoreModule`). `DataRootModule` requires a per-test
 * filesystem root path and is therefore supplied by callers via `withEnv`'s lazy
 * `tempRoot` fixture rather than registered here as a zero-arg module.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { DbTestModule } from "../../db/test/testing.js";
import { ScopeSchema, ServerIdentityModule } from "../src/index.js";
import { ScopeStoreModule } from "../src/plugin.js";

@Module()
export class ScopeTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/scope",
    deps: [DbTestModule],
    modules: [ScopeSchema, ServerIdentityModule, ScopeStoreModule],
  };
}
