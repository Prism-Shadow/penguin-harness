/**
 * Floe's web half: it draws the blocks of a reply through the chat's slot for reply blocks. Drawn
 * only while the plugin's server module runs, so with the plugin off a reply shows as text.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { floeReplyBlocks } from "./reply-blocks";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "floe.server", module: "FloeModule" }],
    "ChatModule.replyBlocks": [{ id: "floe.blocks", order: 10 }],
  },
})
export class FloeWebModule {
  @Bind("floe.blocks") blocks = floeReplyBlocks;
}
