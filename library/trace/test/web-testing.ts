/**
 * Web test enricher for `library/trace`: contributes `TracesWebModule`.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { TracesWebModule } from "../src/web/traces/module.js";

@Module()
export class TraceWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/trace",
    modules: [TracesWebModule],
  };
}
