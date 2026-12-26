import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { BackgroundImageStore, UserDraftsStore } from "./account-data.js";
import { BackgroundImagesRepo } from "./repos/background-images.js";
import { UserDraftsRepo } from "./repos/user-drafts.js";
import { AuthSchema } from "./schema.js";

/**
 * What an account keeps on the server beside its preferences: unsent drafts and the custom
 * background image. A group of its own rather than part of the settings group, so a stand-in
 * for the settings store does not have to stand in for these too.
 */
@Module({
  children: [UserDraftsRepo, BackgroundImagesRepo],
  exports: [UserDraftsStore, BackgroundImageStore],
})
export class AccountDataModule {}

export default { modules: [AuthSchema, AccountDataModule] } satisfies Plugin;
