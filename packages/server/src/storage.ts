/** Core SQLite, data-root, server-identity, and scope storage module. Only the host closes SQLite. */
import { Module } from "@prismshadow/penguin-core/kernel";
import { Db, DbModule } from "@prismshadow/penguin-library-db";
import {
  DataRoot,
  DataRootModule,
  ScopeIds,
  ScopeIdsRepo,
  ScopeNodes,
  ScopeNodesRepo,
  ScopeSchema,
  ServerIdentity,
  ServerIdentityModule,
} from "@prismshadow/penguin-library-scope";

@Module({
  children: [
    ScopeSchema,
    DbModule,
    DataRootModule,
    ServerIdentityModule,
    ScopeIdsRepo,
    ScopeNodesRepo,
  ],
  exports: [Db, DataRoot, ServerIdentity, ScopeIds, ScopeNodes],
})
export class StorageModule {}
