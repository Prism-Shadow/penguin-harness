import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { AgentApiTestModule } from "../../agent-api/test/testing.js";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { ModelModule } from "../src/plugin.js";
import { ModelSchema } from "../src/schema.js";

/** Lift-chain test module for `library/model` (Node domain). */
@Module()
export class ModelTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/model",
    modules: [ModelSchema, ModelModule],
    deps: [DbTestModule, HttpTestModule, SysTestModule, AgentApiTestModule],
  };
}
