import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { ModelOffPeakSchedules, ModelPromotions, ModelProviderAuthTokens } from "./model.js";
import { ModelPromotionsRepo } from "./repos/model-promotions.js";
import { ModelOffPeakRepo } from "./repos/model-off-peak.js";
import { ModelProviderAuthTokensRepo } from "./repos/model-provider-auth-tokens.js";
import { ModelSchema } from "./schema.js";

/** Model promotions, off-peak schedules, and provider OAuth refresh token repositories. */
@Module({
  children: [ModelPromotionsRepo, ModelOffPeakRepo, ModelProviderAuthTokensRepo],
  exports: [ModelPromotions, ModelOffPeakSchedules, ModelProviderAuthTokens],
})
export class ModelModule {}

export default { modules: [ModelSchema, ModelModule] } satisfies Plugin;
