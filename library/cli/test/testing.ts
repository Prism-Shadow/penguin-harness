import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";

/**
 * Shared test module for `@prismshadow/penguin-library-cli`.
 *
 * `library/cli` exposes pure helpers and file/HTTP face classes with no `@Module` or
 * `@Component` declarations, so this enricher registers the domain node in the lift chain.
 */
@Module()
export class CliTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/cli",
    modules: [],
  };
}
