import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { ICONS } from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

import { panelLabel, type DockPanelBodyProps, type PanelId } from "../dock/index";

import { useChatDock } from "./session/main-dock-context";
import { ChatMemoryView } from "./memory-view";
function draftPlaceholder(id: PanelId) {
  return (
    <Empty className="style-penguin h-full">
      <EmptyHeader>
        <EmptyTitle>{panelLabel(id)}</EmptyTitle>
        {/* The schedules tab says what the first message unlocks; the other tabs share one line. */}
        <EmptyDescription>
          {id === "schedules" ? S.schedule.panelDraftEmpty : S.dock.draftEmpty}
        </EmptyDescription>
      </EmptyHeader>
    </Empty>
  );
}
function MemoryPanelBody({ active }: DockPanelBodyProps) {
  const { selected, sessionMemoryChanges, memoryListing, memoryRequest, openMemorySettings } =
    useChatDock();
  if (!selected) return draftPlaceholder("memory");
  return (
    <div className="style-penguin contents [--dock-gutter:--spacing(3)]">
      <ChatMemoryView
        key={selected.sessionId}
        session={selected}
        changes={sessionMemoryChanges}
        scopes={memoryListing.scopes}
        listingError={memoryListing.error}
        request={memoryRequest}
        active={active}
        onDeleted={memoryListing.reload}
        // Adding, exporting and importing live on the agent-settings memory tab, of the Agent
        // on the machine this conversation is on.
        machineId={memoryListing.machineId}
        onOpenSettings={() => openMemorySettings(selected.agentId, memoryListing.machineId)}
      />
    </div>
  );
}
export const mainPanelDefinition = {
  id: "memory",
  label: () => S.chat.memoryViewTitle,
  glyph: ICONS.brain,
  order: 30,
  Body: MemoryPanelBody,
};
