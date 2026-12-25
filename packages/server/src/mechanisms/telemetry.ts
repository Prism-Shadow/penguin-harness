/**
 * The telemetry mechanism (PRFC-0008) lives in the observability library
 * (`@prismshadow/penguin-library-observability/telemetry`) — the mechanism face a node may
 * require, declared apart from what implements it (telemetry/service.ts). This file keeps the
 * server's own import paths working.
 */
export {
  Telemetry,
  type TelemetryKeys,
  type TelemetryQuery,
  type TelemetrySample,
  type TelemetrySampleInput,
} from "@prismshadow/penguin-library-observability/telemetry";
