/**
 * Multi-session mode's web half: it draws `<Sessions />` in a reply from live data. Drawn only
 * while the plugin's server module runs; without it the block reads as text.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { SessionsBlock } from "./sessions-block";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "multi-session.server", module: "MultiSessionModule" }],
    "ChatModule.liveBlocks": [{ id: "multi-session.board", name: "Sessions", order: 10 }],
  },
})
export class MultiSessionWebModule {
  @Bind("multi-session.board") board = SessionsBlock;
}
