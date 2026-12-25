import { machineForSession } from "../../lib/session-machines";
import { EmptyState, ICONS } from "@prismshadow/penguin-ui";
import { S } from "../../lib/strings";
import { panelLabel, type DockPanelBodyProps, type PanelId } from "../../lib/dock-panel-registry";

import { PortsPanel } from "./ports-panel";
import { useChatSession } from "../../lib/chat-session";
function draftPlaceholder(id: PanelId) {
  return (
    <EmptyState
      title={panelLabel(id)}
      description={S.dock.draftEmpty}
    />
  );
}
function PortsPanelBody({ active }: DockPanelBodyProps) {
  const { selected } = useChatSession();
  if (!selected) return draftPlaceholder("ports");
  const machineId = machineForSession(selected.sessionId);
  return (
    <PortsPanel
      // Keyed by the Workspace, not the Session: a forward belongs to the directory on
      // its machine, and two conversations there are looking at the same rows.
      key={`${machineId ?? ""}:${selected.workspace}`}
      machineId={machineId}
      workspace={selected.workspace}
      active={active}
    />
  );
}
export const mainPanelDefinition = {
  id: "ports",
  label: () => S.ports.panelTitle,
  glyph: ICONS.arrowsOpposed,
  order: 80,
  Body: PortsPanelBody,
};
