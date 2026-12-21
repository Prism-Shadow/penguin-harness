/**
 * The sidebar module: the navigation column and its folded rail, filled from its slots
 * (iface.ts), each contribution following its module's server-module gate (gated.ts). The shell `@Use`s what it provides to mount both; the column's New chat entries
 * open the chat module's drafts.
 */
import { Module, Provide, Use, type ClassCtx } from "@prismshadow/penguin-core/kernel";

import type { ChatDrafts } from "@prismshadow/penguin-library-session/web";
import type { Sidebar } from "./iface";
import { sidebarDeps, useColumnStateOf, type SidebarDeps } from "./deps";

import { badgesOf, composeModes, composeNotes, modesOf, sectionsOf } from "./modes";
import { gatedBadges, gatedModes, gatedSections } from "./gated";
import { Sidebar as SidebarColumn } from "./sidebar";
import { CollapsedRail } from "./rail";
import { withRouteSidebar } from "../../lib/route-sidebar";

@Module()
export class SidebarModule {
  @Provide() sidebar!: Sidebar;
  @Use() drafts!: ChatDrafts;
  setup({ contributions }: ClassCtx) {
    const modes = modesOf(gatedModes(contributions.modes ?? []));
    const badges = badgesOf(gatedBadges(contributions.navBadges ?? []));
    const deps: SidebarDeps = {
      sections: sectionsOf(gatedSections(contributions.sections ?? [])),
      modes,
      badges,
      useModes: composeModes(modes),
      useNotes: composeNotes(badges),
      drafts: this.drafts,
    };
    this.sidebar = {
      // A route with its own sidebar (Settings) fills the column and the rail while it is open.
      Column: withRouteSidebar(sidebarDeps.provide(deps, SidebarColumn), "Column"),
      Rail: withRouteSidebar(sidebarDeps.provide(deps, CollapsedRail), "Rail"),
      useColumnState: () => useColumnStateOf(deps),
    };
  }
}
