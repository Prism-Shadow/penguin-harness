/**
 * The session list: the sidebar's development-mode section (section.tsx), on the chat module's
 * drafts, with the row extensions other modules contribute to its `rowActions` slot (iface.ts);
 * and above it, the group of the Agent's apps (main-sidebar-apps.tsx), drawn as the list's groups
 * are. The title above an open conversation has its row's menu, so it comes from here too.
 */
import { Bind, Module, Provide, Use, type ClassCtx } from "@prismshadow/penguin-core/kernel";

import type { SidebarSection } from "@prismshadow/penguin-web/internal";
import type { ChatDrafts } from "../chat";
import { setTitleWithMenu } from "../lib/conversation-title";
import { TitleWithMenu } from "./conversation-title";
import type { SessionList } from "./iface";
import { sessionListDeps } from "./deps";
import { composeMarks, gatedRowActions, rowExtensionsOf } from "./row-actions";
import { MainSessionListSection } from "./main-sidebar-fragments";
import { MainSidebarApps } from "./main-sidebar-apps";

@Module({
  contributes: {
    "SidebarModule.sections": [
      { id: "session-list.apps", mode: "dev", place: "body", order: 20 },
      { id: "session-list.section", mode: "dev", place: "body", order: 30 },
    ],
  },
})
export class SessionListModule {
  @Provide() sessionList!: SessionList;
  @Use() drafts!: ChatDrafts;
  @Bind("session-list.apps") apps: SidebarSection = { Full: MainSidebarApps, foldsInPlace: true };
  @Bind("session-list.section") section!: SidebarSection;
  setup({ contributions }: ClassCtx) {
    const rows = rowExtensionsOf(gatedRowActions(contributions.rowActions ?? []));
    const deps = { drafts: this.drafts, rows, useRowMarks: composeMarks(rows.marks) };
    this.section = {
      // main sidebar owns evolved list state; the slot carries its live renderer.
      Full: sessionListDeps.provide(deps, MainSessionListSection),
    };
    setTitleWithMenu(TitleWithMenu);
    this.sessionList = {};
  }
}
