import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { TraceIndexRepo } from "./repos/trace-index.js";
import { TraceSchema } from "./schema.js";
import { TraceIndexStore } from "./trace.js";

/** Trace file and session index repository. */
@Module({
  children: [TraceIndexRepo],
  exports: [TraceIndexStore],
})
export class TraceIndexStoreModule {}

export default { modules: [TraceSchema, TraceIndexStoreModule] } satisfies Plugin;
