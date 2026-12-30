import { useEffect, useRef, useState } from "react";
import { onCommand } from "@prismshadow/penguin-web/internal";

import type { useMainSidebarGroupMode } from "./main-sidebar-group-mode";

export function useMainSidebarSearchOpen(scope: ReturnType<typeof useMainSidebarGroupMode>) {
  const { inCompany } = scope;

  /** Live title search: the input's visibility and its query (transient — never persisted). */
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  // The sessions.search command: open the field, or put the caret back into an open one. It
  // declines (the browser's own key runs) when the field could not be seen: company mode has
  // no session list, and the pinned sidebar is `display: none` below the `md` breakpoint while
  // still mounted. Re-registered when the field opens or closes so the handler reads the state.
  useEffect(
    () =>
      onCommand(
        "sessions.search",
        () => {
          if (searchOpen) searchInputRef.current?.focus();
          else setSearchOpen(true);
        },
        () =>
          !inCompany && (rootRef.current === null || rootRef.current.getClientRects().length > 0),
      ),
    [searchOpen, inCompany],
  );
  const [searchQuery, setSearchQuery] = useState("");
  return {
    ...scope,
    searchOpen,
    setSearchOpen,
    searchInputRef,
    rootRef,
    searchQuery,
    setSearchQuery,
  };
}
