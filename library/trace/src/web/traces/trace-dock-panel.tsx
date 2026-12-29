/**
 * The Trace panel (`DockModule.panels`, kind `trace`): the open conversation's Trace files,
 * started over per conversation (keyed by Session) and re-read on every settled turn.
 */
import { DraftPanelEmpty, useChatSession } from "@prismshadow/penguin-web/internal";
import { TracePanel } from "./trace-panel";

export function TraceDockPanel({ active }: { active: boolean }) {
  const { selected, settledTurnSignal } = useChatSession();
  if (!selected) return <DraftPanelEmpty />;
  return (
    <div className="style-penguin flex h-full min-h-0 flex-1 flex-col [--dock-gutter:--spacing(3)] [--pane-header-height:--spacing(12)]">
      <TracePanel
        key={selected.sessionId}
        session={selected}
        active={active}
        reloadSignal={settledTurnSignal}
      />
    </div>
  );
}
