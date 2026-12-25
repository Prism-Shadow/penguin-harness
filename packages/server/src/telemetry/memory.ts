/**
 * Telemetry's memoryCost estimate (PRFC-0008) lives in the observability library
 * (`@prismshadow/penguin-library-observability/telemetry`). This file keeps the server's own
 * import paths working.
 */
export { estimateBytes } from "@prismshadow/penguin-library-observability/telemetry";
