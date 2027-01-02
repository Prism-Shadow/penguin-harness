import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { ErrorLog, Errors, UsageQueries, UsageRecording, UsageStore } from "./observability.js";
import { ErrorsRepo } from "./repos/errors.js";
import { UsageRepo } from "./repos/usage.js";
import { ErrorRecorder } from "./error-recorder.js";
import { ObservabilitySchema } from "./schema.js";
import { UsageRecorder } from "./usage-recorder.js";
import { UsageService } from "./usage-service.js";

/** Error logging, token/cost usage repositories, recorders, and query service. */
@Module({
  children: [ErrorsRepo, ErrorRecorder, UsageRepo, UsageRecorder, UsageService],
  exports: [ErrorLog, Errors, UsageStore, UsageRecording, UsageQueries],
})
export class ObservabilityModule {}

export default { modules: [ObservabilitySchema, ObservabilityModule] } satisfies Plugin;
