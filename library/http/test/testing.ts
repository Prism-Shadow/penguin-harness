import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { DbTestModule } from "../../db/test/testing.js";
import { PrincipalTestModule } from "../../principal/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";

/**
 * Test module for `library/http`.
 *
 * `library/http` exports pure HTTP/socket helpers and `@Interface()` host ports with no
 * `@Module` or `@Component` classes of its own; this enricher anchors the domain in lift chains.
 * Intentionally excludes `AuthTestModule` to avoid circular runtime imports.
 */
@Module()
export class HttpTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/http",
    modules: [],
    deps: [DbTestModule, SysTestModule, PrincipalTestModule],
  };
}
