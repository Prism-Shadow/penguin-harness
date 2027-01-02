import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";

/**
 * Node test module for `library/toolchain`.
 *
 * `library/toolchain` is a build-time CLI/AST library with no runtime `@Module`/`@Component`
 * classes and no workspace library dependencies; tests exercise its pure planners, AST
 * extractors, and Commander entrypoint over temporary fixture directories.
 */
@Module()
export class ToolchainTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/toolchain",
    modules: [],
    deps: [],
  };
}
