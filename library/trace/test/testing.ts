/**
 * Node test enricher for `library/trace`: contributes the real trace schema, index repo,
 * reconciler, trace service, and live-stream registry with no domain fakes.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import type { TestEnricher } from "@prismshadow/penguin-testing";
import { DbTestModule } from "../../db/test/testing.js";
import { HttpTestModule } from "../../http/test/testing.js";
import { ModelTestModule } from "../../model/test/testing.js";
import { SessionTestModule } from "../../session/test/testing.js";
import { SysTestModule } from "../../sys/test/testing.js";
import { LiveStreamRegistry } from "../src/history-stream.js";
import { TraceIndexRepo } from "../src/repos/trace-index.js";
import { TraceSchema } from "../src/schema.js";
import { TraceIndexService } from "../src/trace-index.js";
import { TraceService } from "../src/trace-service.js";

@Module()
export class TraceTestModule {
  @Bind("default") readonly default: TestEnricher = {
    domain: "library/trace",
    deps: [DbTestModule, HttpTestModule, ModelTestModule, SessionTestModule, SysTestModule],
    modules: [TraceSchema, TraceIndexRepo, TraceIndexService, TraceService, LiveStreamRegistry],
  };
}
