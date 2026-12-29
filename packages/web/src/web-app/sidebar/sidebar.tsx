import { useLayoutEffect } from "react";
import { useMainSidebarController, useSidebarApps } from "@prismshadow/penguin-library-session/web";
import { navPagesOf, useWebAppPages } from "../index";
import { sidebarDeps } from "./deps";
import type { MainSidebarProps } from "../../lib/main-sidebar-bindings";
import { useConversationId } from "../../lib/session-app-dock";
import { useOnSystemApp } from "../../lib/system-apps";
import { usePageWorkspace } from "../../lib/page-workspace-context";
import { createMainSidebarNavigation } from "./main-navigation";
import { renderMainSidebarFrame } from "./main-frame";

/** One live state chain; the frame composes the actual contributed list. */
export function Sidebar(props: MainSidebarProps) {
  const state = useMainSidebarController(props, navPagesOf, useWebAppPages, sidebarDeps.useDeps);
  const { onCollapse, initialSearchOpen = false } = props;
  const { setSearchOpen } = state;
  // The search shortcut pressed on the rail: the column comes with its search open.
  useLayoutEffect(() => {
    if (initialSearchOpen) setSearchOpen(true);
  }, [initialSearchOpen, setSearchOpen]);
  const onSystemApp = useOnSystemApp();
  // One row of the column is the current page. With a page in a conversation's panel it is the
  // conversation's: the panel is part of it, and its tab names the page. An app on screen by itself
  // has its own row in the Apps list, and the App Center's nav row stands down for it.
  const inPanel = useConversationId() !== null;
  const workspace = usePageWorkspace();
  const { rows } = useSidebarApps(workspace?.layout.pages);
  const appRowLit = rows.some((row) => row.page.id === workspace?.current?.id);
  return renderMainSidebarFrame({
    ...createMainSidebarNavigation(state, { onSystemApp, appRowLit, inPanel }),
    onCollapse,
    initialSearchOpen,
  });
}
