/**
 * Layer 1 web Test Module for `library/organization`.
 *
 * Kept separate from `./testing.js` so Node-only tests never import React, DOM, or CSS.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { CompanyModule } from "../src/web/company/module";

@Module()
export class OrganizationWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/organization",
    modules: [CompanyModule],
  };
}
