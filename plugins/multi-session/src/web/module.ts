/**
 * Multi-session mode's web half: it draws `<Sessions />` in a reply from live data, and the same
 * board in the side panel, which the conversation's toolbar opens wherever the reader is. Drawn
 * only while the plugin's server module runs; without it the block reads as text.
 */
import { Bind, Module } from "@prismshadow/penguin-core/kernel";
import { boardPanel, useBoardButton } from "./board-panel";
import { SessionsBlock } from "./sessions-block";

@Module({
  contributes: {
    "WebAppModule.serverModules": [{ id: "multi-session.server", module: "MultiSessionModule" }],
    "ChatModule.liveBlocks": [{ id: "multi-session.board", name: "Sessions", order: 10 }],
    "ChatModule.toolbarPanels": [{ id: "multi-session.button", kind: "sessions", order: 10 }],
    "DockModule.panels": [
      {
        id: "multi-session.panel",
        kind: "sessions",
        title: "Session board",
        titleZh: "会话看板",
        icon: "kanban",
        order: 90,
      },
    ],
  },
})
export class MultiSessionWebModule {
  @Bind("multi-session.board") board = SessionsBlock;
  @Bind("multi-session.button") button = useBoardButton;
  @Bind("multi-session.panel") panel = boardPanel;
}
