/**
 * Buttons of a conversation's toolbar that open another module's dock panel
 * (`ChatModule.toolbarPanels`), recorded by the chat module at boot. A button wears its panel's
 * name and mark, says how many things behind it wait for the user, and puts the panel away again
 * when it is pressed while the panel is on screen. It is there while its module's server half runs
 * and the contributor offers it for this conversation.
 */
import { useSyncExternalStore } from "react";
import { PanelsToolbar } from "@prismshadow/penguin-ui";
import type { ToolbarPanel } from "@prismshadow/penguin-web-plugin";
import {
  contributionShown,
  panelGlyphPath,
  panelLabel,
  subscribeModuleGates,
} from "@prismshadow/penguin-web/internal";
import { dockVersion, isTabShown, openPanel, panelDock, subscribeDock, toggleDock } from "../dock";

interface Entry {
  kind: string;
  /** The contributor's hook. */
  useState: ToolbarPanel;
  /** The contributing module. */
  from: string;
}

let entries: readonly Entry[] = [];

/** The chat module's side: the contributed buttons, in order. */
export function setToolbarPanels(next: readonly Entry[]): void {
  entries = next;
}

/** Opens a panel where it lives; one that is on screen is put away with its dock. */
export function togglePanel(kind: string): void {
  const home = panelDock(kind);
  if (home !== null && isTabShown(kind)) toggleDock(home);
  else openPanel(kind);
}

function ToolbarPanelButton({ entry, sessionId }: { entry: Entry; sessionId: string }) {
  const state = entry.useState(sessionId);
  useSyncExternalStore(subscribeDock, dockVersion, dockVersion);
  if (state === null) return null;
  return (
    <PanelsToolbar
      toggles={[
        {
          key: entry.kind,
          label: panelLabel(entry.kind),
          ...(state.tooltip === undefined ? {} : { tooltip: state.tooltip }),
          glyph: panelGlyphPath(entry.kind),
          active: isTabShown(entry.kind),
          count: state.waiting,
          onToggle: () => togglePanel(entry.kind),
        },
      ]}
    />
  );
}

const running = (): string =>
  entries
    .filter(({ from }) => contributionShown(from))
    .map(({ kind }) => kind)
    .join(" ");

export function ToolbarPanels({ sessionId }: { sessionId: string }) {
  const shown = useSyncExternalStore(subscribeModuleGates, running, running).split(" ");
  return entries
    .filter(({ kind }) => shown.includes(kind))
    .map((entry) => (
      <ToolbarPanelButton key={`${sessionId} ${entry.kind}`} entry={entry} sessionId={sessionId} />
    ));
}
