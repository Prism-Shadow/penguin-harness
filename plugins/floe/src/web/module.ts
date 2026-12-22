/**
 * Floe's web half: it draws the blocks of a reply through the chat's slot for reply blocks. Drawn
 * only while the plugin's server module runs, so with the plugin off a reply shows as text.
 */
import { Module } from "@prismshadow/penguin-core/kernel";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "floe.server", module: "FloeModule" }],
  },
})
export class FloeWebModule {}
