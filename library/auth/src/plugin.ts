import { Module } from "@prismshadow/penguin-core/kernel";
import type { Plugin } from "@prismshadow/penguin-core/plugin";
import { BackgroundImageStore, UserDraftsStore, UserFontsStore } from "./account-data.js";
import { BackgroundImagesRepo } from "./repos/background-images.js";
import { UserDraftsRepo } from "./repos/user-drafts.js";
import { UserFontsRepo } from "./repos/user-fonts.js";
import { AuthSchema } from "./schema.js";

/**
 * What an account keeps on the server beside its preferences: unsent drafts, the custom
 * background image and the fonts it brought. A group of its own rather than part of the settings group, so a stand-in
 * for the settings store does not have to stand in for these too.
 */
@Module({
  children: [UserDraftsRepo, BackgroundImagesRepo, UserFontsRepo],
  exports: [UserDraftsStore, BackgroundImageStore, UserFontsStore],
})
export class AccountDataModule {}

export default { modules: [AuthSchema, AccountDataModule] } satisfies Plugin;
