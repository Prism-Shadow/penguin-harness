import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";

/**
 * Layer 1 test module for `@prismshadow/penguin-desktop`.
 *
 * The desktop package is an Electron shell with no kernel `@Module`/`@Component`
 * classes in `src/`. System-edge fakes (`electron`, `electron-updater`, child
 * processes, temp dirs, clocks, and HTTP) are owned directly by its unit tests
 * until Wave 2/3 lift any shared edge helpers here.
 */
@Module()
export class DesktopTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "packages/desktop",
    modules: [],
  };
}
