/**
 * Web test module for `library/session`.
 *
 * Kept separate from `test/testing.ts` so Node tests never import React/DOM/web modules.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { ChatModule } from "../src/web/chat/module.js";
import { DockModule } from "../src/web/dock/module.js";
import { SchedulesModule } from "../src/web/schedules/module.js";
import { SessionListModule } from "../src/web/session-list/module.js";

@Module()
export class SessionWebTestModule {
  @Bind("web") readonly web: TestEnricher = {
    domain: "library/session",
    modules: [ChatModule, DockModule, SchedulesModule, SessionListModule],
  };
}
