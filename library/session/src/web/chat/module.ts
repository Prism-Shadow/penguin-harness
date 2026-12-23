import { mainPanelDefinition as mainPanelmemory } from "./main-memory-panel";
import { mainPanelDefinition as mainPanelagents } from "./main-agents-panel";
/**
 * The chat page: the conversation, its draft and Session views; what other modules move when a
 * conversation takes a new id (`sessionHandovers`, iface.ts) and the rows they add to a web
 * link's menu (`linkActions`); its drafts for the surfaces that start and list them; the two
 * dock panels that show the conversation itself: its subagents and its memory (panels/); and the
 * end of a message begun for a conversation still loading, once another page is on screen
 * (type-ahead.ts).
 */
import type { ComponentType } from "react";
import {
  Bind,
  Module,
  Provide,
  type ClassCtx,
  type Contributed,
} from "@prismshadow/penguin-core/kernel";
import type {
  DockScopeListener,
  LinkAction,
  Ordered,
  SessionHandover,
} from "@prismshadow/penguin-web-plugin";

import { ChatPage } from "./chat-page";
import { chatDrafts } from "./chat-drafts";
import type { Chat, ChatDrafts } from "./iface";
import { setLinkActions } from "./link-actions";
import { setSessionHandovers } from "./session-handover";
import { endTyping } from "./type-ahead";

/** A slot's contributions by `order`. */
const byOrder = (list: readonly Contributed[] | undefined): Contributed[] =>
  [...(list ?? [])].sort(
    (a, b) => (a.data as unknown as Ordered).order - (b.data as unknown as Ordered).order,
  );

@Module({
  contributes: {
    "WebAppModule.pages": [
      {
        id: "chat.page",
        key: "chat",
        path: "/chat/:sessionId?",
        frame: "shell",
        nav: "none",
        admin: false,
        released: true,
        order: 10,
      },
    ],
    "DockModule.panels": [
      {
        id: "chat.agents-panel",
        kind: "agents",
        title: "Agents panel",
        titleZh: "Agent 面板",
        icon: "robotPair",
        order: 10,
      },
      {
        id: "chat.memory-panel",
        kind: "memory",
        title: "Memory",
        titleZh: "记忆",
        icon: "brain",
        order: 30,
      },
    ],
    "DockModule.scopeListeners": [{ id: "chat.typing", order: 20 }],
  },
})
export class ChatModule {
  @Provide() chat!: Chat;
  @Bind("chat.page") page!: ComponentType;
  @Bind("chat.agents-panel") agentsPanel = { mainDefinitions: [mainPanelagents] };
  @Bind("chat.memory-panel") memoryPanel = { mainDefinitions: [mainPanelmemory] };
  // New chat's docks are its Project's: `project:new`.
  @Bind("chat.typing") typing: DockScopeListener = ({ scope }) =>
    endTyping((id) => id !== scope && scope?.endsWith(`:${id}`) !== true);
  @Provide() drafts: ChatDrafts = chatDrafts;
  setup({ contributions }: ClassCtx) {
    setSessionHandovers(
      byOrder(contributions.sessionHandovers).map((c) => c.code as SessionHandover),
    );
    setLinkActions(
      byOrder(contributions.linkActions).map((c) => ({
        action: c.code as LinkAction,
        from: c.from,
      })),
    );
    this.page = ChatPage;
    this.chat = {};
  }
}
