import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@prismshadow/penguin-kit";
import { ICONS } from "@prismshadow/penguin-ui";
import { S, machineForSession } from "@prismshadow/penguin-web/internal";

import { panelLabel, type PanelId } from "../dock/index";

import { approvalModeChoices } from "./approval-mode";
import { useChatDock } from "./session/main-dock-context";
import { SubagentsView } from "./subagents-view";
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
function AgentsPanelBody({ active }: { active: boolean }) {
  const {
    selected,
    panelModel,
    stream,
    ctx,
    subagentFocus,
    subagentTaskScope,
    models,
    onChangePermission,
    modeSaving,
    parentThinkingLevel,
  } = useChatDock();
  if (!selected) return draftPlaceholder("agents");
  if (stream.sessionId !== selected.sessionId) return null;
  return (
    <div className="style-penguin contents [--dock-gutter:--spacing(3)]">
      <SubagentsView
        key={JSON.stringify([
          selected.projectId,
          selected.sessionId,
          machineForSession(selected.sessionId),
        ])}
        session={selected}
        // The merged view (backfilled windows included): a chip on an older turn keeps
        // its historical graph and child conversation reachable after pagination.
        model={panelModel}
        version={stream.version}
        taskRunning={stream.taskState !== "idle"}
        ctx={ctx}
        focusRequest={subagentFocus}
        taskScope={subagentTaskScope}
        subagents={stream.subagents}
        connection={stream.subscriptionGeneration}
        models={models?.models ?? []}
        approvalMode={selected.approvalMode}
        approvalModes={approvalModeChoices(selected.client, selected.approvalMode)}
        onChangePermission={onChangePermission}
        modeSaving={modeSaving}
        parentThinkingLevel={parentThinkingLevel}
        onScreen={active}
      />
    </div>
  );
}
export const mainPanelDefinition = {
  id: "agents",
  label: () => S.chat.openAgents,
  glyph: ICONS.robotPair,
  order: 10,
  Body: AgentsPanelBody,
};
