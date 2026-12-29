/**
 * A Workspace group's "Browse files" in the session list: the dock's Files panel on that directory.
 * A page already on it only brings the panel up; anywhere else lands on a new-chat draft for the
 * folder, as the dock belongs to the conversation on screen.
 */
import { MENU_KEY, S } from "@prismshadow/penguin-web/internal";
import type { RowAction } from "@prismshadow/penguin-web/internal";

import { docksOnScreen, openPanel } from "./dock-state";
import { dockWorkspace } from "./dock-terminal";

export const browseFilesAction: RowAction = {
  workspaceEntry: {
    id: "browse-files",
    label: () => S.chat.browseWorkspaceFiles,
    icon: "folderOpen",
    hotkey: MENU_KEY.browse,
    run: ({ path, machineId }, host) => {
      const here = dockWorkspace();
      if (docksOnScreen() && here !== null && here.path === path && here.machineId === machineId) {
        openPanel("workspace");
        host.onNavigate?.();
        return;
      }
      host.newChat({ workspace: path, ...(machineId ? { machineId } : {}), browseFiles: true });
    },
  },
};
