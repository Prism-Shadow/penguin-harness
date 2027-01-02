/**
 * Layer 1 Test Module for `library/organization`.
 *
 * Contributes the real organization kernel modules (`OrganizationSchema` and `OrgCacheModule`)
 * to the `"default"` test environment without importing React, DOM, or CSS modules.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentTestModule } from "../../agent/test/testing.js";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { AuthTestModule } from "../../auth/test/testing.js";
import { CliTestModule } from "../../cli/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { MessagingTestModule } from "../../messaging/test/testing.js";
import { ObservabilityTestModule } from "../../observability/test/testing.js";
import { PluginTestModule } from "../../plugin/test/testing.js";
import { ProjectTestModule } from "../../project/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SettingTestModule } from "../../setting/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { TraceTestModule } from "../../trace/test/testing.js";
import { OrgCacheModule } from "../src/plugin.js";
import { OrganizationSchema } from "../src/schema.js";

@Module()
export class OrganizationTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/organization",
    modules: [OrganizationSchema, OrgCacheModule],
    deps: [
      AgentTestModule,
      AgentApiTestModule,
      AuthTestModule,
      CliTestModule,
      DbTestModule,
      HttpTestModule,
      MessagingTestModule,
      ObservabilityTestModule,
      PluginTestModule,
      ProjectTestModule,
      SessionTestModule,
      SettingTestModule,
      SysTestModule,
      TraceTestModule,
    ],
  };
}
