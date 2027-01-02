import { Module } from "@prismshadow/penguin-core/plugin";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { WorkspaceFiles } from "./contract.js";
import { UserDraftsRepo } from "./repos/user-drafts.js";
import { WorkspaceSchema } from "./schema.js";
import { UserDraftsStore } from "./user-drafts-store.js";
import { WorkspaceFilesService } from "./workspace-files-service.js";

/** Workspace file browsing, editing, creation, move, removal, and search service. */
@Module({
  children: [WorkspaceFilesService],
  exports: [WorkspaceFiles],
})
export class WorkspaceFilesModule {}

/** Per-user unsent drafts storage across Projects, Sessions, and channels. */
@Module({
  children: [UserDraftsRepo],
  exports: [UserDraftsStore],
})
export class UserDraftsModule {}

export default {
  modules: [WorkspaceSchema, WorkspaceFilesModule, UserDraftsModule],
} satisfies Plugin;
