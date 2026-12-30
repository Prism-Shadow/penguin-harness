/**
 * Floe's web half: it draws the blocks of a reply through the chat's slot for reply blocks. Drawn
 * only while the plugin's server module runs, so with the plugin off a reply shows as text.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { floeOffer } from "./offer";
import { floeReplyBlocks } from "./reply-blocks";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "floe.server", module: "FloeModule" }],
    "ChatModule.replyBlocks": [{ id: "floe.blocks", order: 10 }],
    "ChatModule.pluginOffers": [{ id: "floe.offer", order: 10, plugin: "floe", skill: "floe" }],
  },
})
export class FloeWebModule {
  @Bind("floe.blocks") blocks = floeReplyBlocks;
  @Bind("floe.offer") offer = floeOffer;
}
