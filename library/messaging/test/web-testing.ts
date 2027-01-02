/**
 * Web-half TestEnricher for `library/messaging`.
 *
 * Kept separate from `test/testing.ts` so Node suites never pull React/DOM/CSS imports.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { MessagingModule } from "../src/web/module.js";

@Module()
export class MessagingWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/messaging",
    modules: [MessagingModule],
  };
}
