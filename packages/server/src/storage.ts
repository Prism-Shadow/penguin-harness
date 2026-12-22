/** Core SQLite, data-root, server-identity, and scope-schema storage module. Only the host closes SQLite. */
import { Module } from "@prismshadow/penguin-core/kernel";
import { Db, DbModule } from "@prismshadow/penguin-library-db";
import {
  DataRoot,
  DataRootModule,
  ScopeSchema,
  ServerIdentity,
  ServerIdentityModule,
} from "@prismshadow/penguin-library-scope";

@Module({
  children: [ScopeSchema, DbModule, DataRootModule, ServerIdentityModule],
  exports: [Db, DataRoot, ServerIdentity],
})
export class RuntimeStorageModule {}
