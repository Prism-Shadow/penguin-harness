import { mainPanelDefinition as mainPanelmemory } from "./main-memory-panel";
import { mainPanelDefinition as mainPanelagents } from "./main-agents-panel";
/**
 * The chat page: the conversation, its draft and Session views; what other modules move when a
 * conversation takes a new id (`sessionHandovers`, iface.ts), the rows they add to a web link's
 * menu (`linkActions`), the notices they stand above the composer (`composerNotices`), the
 * covers they lay over it while its subject is in the way (`sessionCovers`) and the hooks they
 * answer when a conversation's history read stands still (`offlineHistory`) — all held by
 * conversation-views.ts; its drafts for the surfaces that start and list them; and the two dock
 * panels that show the conversation itself: its subagents and its memory (panels/).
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
  ChatComposerCover,
  ChatComposerNotice,
  ChatConversationViews,
  LinkAction,
  Ordered,
  SessionHandover,
} from "@prismshadow/penguin-web-plugin";
import type { ChatItem } from "@prismshadow/penguin-web/internal";

import { ChatPage } from "./chat-page";
import { chatDrafts } from "./chat-drafts";
import type { Chat, ChatDrafts } from "./iface";
import { setLinkActions } from "./link-actions";
import { setSessionHandovers } from "./session-handover";
import { setComposerNotices, setConversationViews, setSessionCovers } from "./conversation-views";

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
        titleZh: "智能体面板",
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
  },
})
export class ChatModule {
  @Provide() chat!: Chat;
  @Bind("chat.page") page!: ComponentType;
  @Bind("chat.agents-panel") agentsPanel = { mainDefinitions: [mainPanelagents] };
  @Bind("chat.memory-panel") memoryPanel = { mainDefinitions: [mainPanelmemory] };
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
    setComposerNotices(
      byOrder(contributions.composerNotices).map((c) => ({
        // The contribution's own id, as the composer's React key (an id is unique where a
        // module's name is not).
        id: c.id,
        from: c.from,
        Notice: c.code as ChatComposerNotice,
      })),
    );
    setSessionCovers(
      byOrder(contributions.sessionCovers).map((c) => ({
        from: c.from,
        cover: c.code as ChatComposerCover,
      })),
    );
    setConversationViews(
      (byOrder(contributions.offlineHistory)[0]?.code as
        ChatConversationViews<ChatItem> | undefined) ?? null,
    );
    this.page = ChatPage;
    this.chat = {};
  }
}
