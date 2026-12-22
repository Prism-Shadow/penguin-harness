/**
 * Floe's server module: the plugin's switch. While it runs, the web half draws the blocks
 * (`WebAppModule.serverModules` names it). It holds no state and serves no route.
 */
import { Module } from "@prismshadow/penguin-core/plugin";

@Module({})
export class FloeModule {}
