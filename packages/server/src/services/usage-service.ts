/**
 * The usage domain's service lives in the observability plugin
 * (@prismshadow/penguin-library-observability/usage-service, mounted via ObservabilityModule).
 * This file preserves the non-DI helper and type re-exports for server import paths.
 */
export { UsageService } from "@prismshadow/penguin-library-observability/usage-service";
export type {
  PricingRates,
  TieredRates,
  PricingLookup,
} from "@prismshadow/penguin-library-observability/usage-service";
export {
  requestCostUsd,
  requestCostParts,
  sumCostParts,
  ZERO_COST_PARTS,
  ratesAt,
} from "@prismshadow/penguin-library-observability/usage-service";
