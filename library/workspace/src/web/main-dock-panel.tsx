import { useContext } from "react";
import { PageIdentity, S, useChatSession } from "@prismshadow/penguin-web/internal";
import { panelLabel } from "@prismshadow/penguin-library-session/web";
import type { DockPanelBodyProps, PanelId } from "@prismshadow/penguin-library-session/web";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { FolderIcon } from "lucide-react";
// p4: KG-5 — kept for the one `glyph` line below — the dock's path-data contract (slice 3) until it
// draws `icon`.
import { ICONS } from "@prismshadow/penguin-ui";

import { WorkspaceBrowser } from "./index";
/** A panel with nothing to show yet: its name, and what would bring it something. */
function PanelEmpty({ title, description }: { title: string; description: string }) {
  return (
    <Empty className="h-full">
      <EmptyHeader>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}

function draftPlaceholder(id: PanelId) {
  return (
    <PanelEmpty
      title={panelLabel(id)}
      // The schedules tab says what the first message unlocks; the other tabs share one line.
      description={id === "schedules" ? S.schedule.panelDraftEmpty : S.dock.draftEmpty}
    />
  );
}
function WorkspacePanelBody({ active, scope }: DockPanelBodyProps) {
  const host = useContext(PageIdentity)?.sessionHost;
  const {
    selected,
    draft,
    draftWorkspace,
    projectId,
    fileOpenRequest,
    settledTurnSignal,
    addComposerReference,
  } = useChatSession();
  // The draft's Files panel browses the folder picked in the composer, addressed by the
  // directory itself; a temporary Workspace has none yet.
  if (!selected && draft && projectId) {
    return draftWorkspace !== null ? (
      <WorkspaceBrowser
        scope={{
          kind: "workspace",
          projectId,
          workspace: draftWorkspace.path,
          machineId: draftWorkspace.machineId,
        }}
        active={active}
        onAddReference={addComposerReference}
      />
    ) : (
      <PanelEmpty title={panelLabel("workspace")} description={S.files.draftTemporary} />
    );
  }
  if (!selected) return draftPlaceholder("workspace");
  return (
    <WorkspaceBrowser
      scope={{
        kind: "session",
        sessionId: selected.sessionId,
        machineId: scope ? scope.machineId : host?.machineId,
      }}
      workspacePath={selected.workspace}
      openRequest={fileOpenRequest}
      active={active}
      reloadSignal={settledTurnSignal}
      onAddReference={selected.archived ? undefined : addComposerReference}
    />
  );
}
export const mainPanelDefinition = {
  id: "workspace",
  label: () => S.chat.workspacePanel,
  glyph: ICONS.folder,
  icon: FolderIcon,
  order: 20,
  Body: WorkspacePanelBody,
};
