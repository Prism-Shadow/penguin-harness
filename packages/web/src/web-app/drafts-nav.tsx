import { useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { CommandPalette, NavRow } from "@prismshadow/penguin-ui";
import { NEW_CHAT_ICON } from "../lib/nav-icons";
import { usePageWorkspace } from "../lib/page-workspace-context";
import { S } from "../lib/strings";
import { useAuth } from "../state/auth";
import { rememberProject } from "../state/project";
import { webAppDeps } from "./deps";

// Only the button goes in the Workbench. The palette and its contents stay in the Web App.
export function DraftsNav({ projectId }: { projectId: string }) {
  const workspace = usePageWorkspace();
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const { user } = useAuth();
  const { drafts } = webAppDeps.useDeps();
  const parked = drafts.useParked(user?.userId ?? null, open ? projectId : null);

  function action(id: string, label: string) {
    return {
      id,
      label,
      run: () => {
        const path = `/chat/${id}`;
        if (workspace) {
          if (id === drafts.newChatId && workspace.resumeDraft()) return;
          void navigate(path);
        } else {
          // A full-page Workbench sits outside ProjectProvider. The draft restores its Agent.
          rememberProject(projectId);
          void navigate(path, { state: { draftFrom: location.key } });
        }
      },
    };
  }

  return (
    <>
      <NavRow
        label={S.chat.draftGroup}
        glyph={NEW_CHAT_ICON}
        surface="muted"
        onClick={() => setOpen(true)}
      />
      {open && (
        <CommandPalette
          open
          onClose={() => setOpen(false)}
          title={S.chat.draftGroup}
          placeholder={S.chat.searchProjectDrafts}
          emptyText={S.chat.noMatchingDrafts}
          actions={[
            ...parked.map(({ id, title }) => action(id, title || S.chat.draftUntitled)),
            // New chat can also have unsent text. Resume it without parking it first.
            action(drafts.newChatId, S.chat.backToNewChat),
          ]}
        />
      )}
    </>
  );
}
