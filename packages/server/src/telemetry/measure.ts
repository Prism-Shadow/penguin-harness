/**
 * The calls a measured module makes (PRFC-0008) live in the observability library
 * (`@prismshadow/penguin-library-observability/telemetry`), for a Telemetry dependency that
 * may be absent (narrow trees and tests omit it). This file keeps the server's own import
 * paths working.
 */
export { spanIn, timeIn } from "@prismshadow/penguin-library-observability/telemetry";
