import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { WorkspaceFiles } from "./contract.js";
import { WorkspaceFilesService } from "./workspace-files-service.js";

/** Workspace file browsing, editing, creation, move, removal, and search service. */
@Module({
  children: [WorkspaceFilesService],
  exports: [WorkspaceFiles],
})
export class WorkspaceFilesModule {}

export default { modules: [WorkspaceFilesModule] } satisfies Plugin;
