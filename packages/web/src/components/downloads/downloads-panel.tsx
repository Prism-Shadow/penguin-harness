/**
 * The download panel bound to the app's download list (lib/downloads/): the shared UI package's
 * docked panel, which the app layout (web-app/app-layout.tsx) docks on the window's right edge in
 * the shell's dock column, or at the bottom of the main column in a window too narrow for one —
 * outside every page either way, so navigating never takes it away. It is there while someone is
 * signed in, the list has rows and the panel is open: it stays open until the user closes it, and
 * the next download opens it again. Each row's actions follow where it stands — Cancel while it
 * moves or waits; Retry once it stopped short; Open (and, in the desktop shell, Show in folder)
 * once it landed; Remove once it is over. While the list has rows, the command palette offers to
 * bring the panel back after it was closed.
 */
import { useMemo, useRef } from "react";
import { DownloadPanel, ICONS } from "@prismshadow/penguin-ui";
import type { DownloadRowAction, DownloadRowView, PaletteAction } from "@prismshadow/penguin-ui";
import { downloads, downloadsStore, useDownloads } from "../../lib/downloads";
import type { DownloadItem } from "../../lib/downloads";
import { FINISHED } from "../../lib/downloads/download-store";
import { amountWords, phaseOf, statusWords } from "../../lib/downloads/download-words";
import { usePageTopInset } from "../../lib/page-top-inset";
import { usePaletteActions } from "../../lib/palette-actions";
import { S } from "../../lib/strings";
import { useAuth } from "../../state/auth";

function actionsOf(item: DownloadItem): DownloadRowAction[] {
  const actions: DownloadRowAction[] = [];
  if (item.state === "running" || item.state === "waiting") {
    actions.push({
      id: "cancel",
      glyph: ICONS.cross,
      label: S.downloads.cancel,
      onClick: () => downloads.cancel(item.id),
    });
  }
  if (item.state === "failed" || item.state === "cancelled" || item.state === "interrupted") {
    actions.push({
      id: "retry",
      glyph: ICONS.rotateCw,
      label: S.downloads.retry,
      onClick: () => void downloads.retry(item.id),
    });
  }
  if (item.state === "done" && item.openable) {
    actions.push({
      id: "open",
      glyph: ICONS.externalLink,
      label: S.downloads.open,
      onClick: () => void downloads.open(item.id),
    });
  }
  if (item.state === "done" && item.revealable) {
    actions.push({
      id: "show",
      glyph: ICONS.folderOpen,
      label: S.downloads.showInFolder,
      onClick: () => downloads.reveal(item.id),
    });
  }
  if (FINISHED.has(item.state)) {
    actions.push({
      id: "remove",
      glyph: ICONS.trash,
      label: S.downloads.remove,
      onClick: () => downloads.remove(item.id),
    });
  }
  return actions;
}

export function rowView(item: DownloadItem): DownloadRowView {
  return {
    id: item.id,
    name: item.name,
    phase: phaseOf(item),
    status: statusWords(item),
    amount: item.state === "running" ? amountWords(item) : null,
    ...(item.state === "running" && item.total !== null && item.total > 0
      ? { value: item.received, max: item.total }
      : {}),
    actions: actionsOf(item),
  };
}

const NO_ACTIONS: readonly PaletteAction[] = [];

const show = () => downloadsStore.setState({ visible: true });

/** Whether the panel is on screen: someone signed in, rows in the list, and the panel open. */
export function useDownloadsPanelShown(): boolean {
  const { user } = useAuth();
  const listed = useDownloads((s) => s.items.length > 0);
  const visible = useDownloads((s) => s.visible);
  return user !== null && listed && visible;
}

/** The command palette's way back to a closed panel, offered while the list has rows. */
export function useDownloadsPalette(): void {
  const { user } = useAuth();
  const listed = useDownloads((s) => s.items.length > 0);
  const palette = useMemo<readonly PaletteAction[]>(
    () =>
      listed
        ? [
            {
              id: "downloads.show",
              label: S.downloads.showPanel,
              keywords: ["downloads"],
              run: show,
            },
          ]
        : NO_ACTIONS,
    [listed],
  );
  usePaletteActions(user ? palette : NO_ACTIONS);
}

/**
 * The panel itself, for the caller that decided it is shown (useDownloadsPanelShown): filling the
 * dock column, its header starting where the page starts (page-top-inset.ts) so it lines up with
 * the headers at the top of the page; or as a band across the bottom of the page.
 */
export function DownloadsPanel({ placement = "side" }: { placement?: "side" | "bottom" }) {
  const items = useDownloads((s) => s.items);
  const latest = useDownloads((s) => s.latest);
  const columnRef = useRef<HTMLDivElement>(null);
  const inset = usePageTopInset(columnRef);
  const running = items.filter((item) => item.state === "running").length;
  const waiting = items.filter((item) => item.state === "waiting").length;
  const anyFinished = items.some((item) => FINISHED.has(item.state));
  const panel = (
    <DownloadPanel
      placement={placement}
      title={S.downloads.title}
      counts={running + waiting > 0 ? S.downloads.counts(running, waiting) : null}
      rows={items.map(rowView)}
      listLabel={S.downloads.list}
      revealId={latest}
      onClose={() => downloadsStore.setState({ visible: false })}
      closeLabel={S.downloads.close}
      clear={
        anyFinished ? { label: S.downloads.clearFinished, onClick: downloads.clearFinished } : null
      }
    />
  );
  if (placement === "bottom") return panel;
  return (
    <div
      ref={columnRef}
      className="flex h-full min-h-0 flex-col"
      style={inset > 0 ? { paddingTop: inset } : undefined}
    >
      {panel}
    </div>
  );
}
