import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { OrgCache } from "./organization.js";
import { OrgCacheRepo } from "./organizations.js";
import { CompanyModule } from "./runtime/module.js";
import { OrganizationSchema } from "./schema.js";

/** Organization cache repository behind the OrgCache contract. */
@Module({
  children: [OrgCacheRepo],
  exports: [OrgCache],
})
export class OrgCacheModule {}

export default { modules: [OrganizationSchema, OrgCacheModule, CompanyModule] } satisfies Plugin;
