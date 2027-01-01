import { createContext, useContext, type Dispatch, type SetStateAction } from "react";
import type { SessionInfo } from "@prismshadow/penguin-server/api";
import type { OpenPage } from "./page-layout";

/** The visible page that owns the window's commands, title and conversation tools. */
export const PaneFocus = createContext(true);
export const usePaneFocus = () => useContext(PaneFocus);

interface Page extends OpenPage {
  /** A qualified page owns its lookup. Apply edits to that same row, not a second copy. */
  setSession?: Dispatch<SetStateAction<SessionInfo | null>>;
}

export const PageIdentity = createContext<Page | undefined>(undefined);
