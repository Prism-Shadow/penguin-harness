/**
 * The download panel bound to the app's download list (lib/downloads/): the shared UI package's
 * card in the bottom-right corner, drawn under the long operations' progress cards in their
 * column (web-app/corner-stack.tsx hands it to `ProgressToasts` as `after`, which portals the
 * column above dialogs), there while someone is signed in, the list has rows and the user has
 * not closed it. Each row's actions follow where it stands — Cancel while it moves or waits;
 * Retry once it stopped short; Open (and, in the desktop shell, Show in folder) once it landed;
 * Remove once it is over. While the list has rows, the command palette offers to bring the panel
 * back after it was closed.
 */
import { useMemo } from "react";
import { DownloadPanel, ICONS } from "@prismshadow/penguin-ui";
import type { DownloadRowAction, DownloadRowView, PaletteAction } from "@prismshadow/penguin-ui";
import { downloads, downloadsStore, useDownloads } from "../../lib/downloads";
import type { DownloadItem } from "../../lib/downloads";
import { FINISHED } from "../../lib/downloads/download-store";
import { amountWords, phaseOf, statusWords } from "../../lib/downloads/download-words";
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

const show = () => downloadsStore.setState({ visible: true, expanded: true });

/** `room`: the most height the corner column leaves the panel while it stands above the composer. */
export function DownloadsLayer({ room = null }: { room?: number | null } = {}) {
  const { user } = useAuth();
  const items = useDownloads((s) => s.items);
  const visible = useDownloads((s) => s.visible);
  const expanded = useDownloads((s) => s.expanded);
  const listed = items.length > 0;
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
  if (!user || !visible || items.length === 0) return null;
  const running = items.filter((item) => item.state === "running").length;
  const waiting = items.filter((item) => item.state === "waiting").length;
  const anyFinished = items.some((item) => FINISHED.has(item.state));
  return (
    <DownloadPanel
      floating={false}
      room={room}
      title={running + waiting > 0 ? S.downloads.titleCounts(running, waiting) : S.downloads.title}
      rows={items.map(rowView)}
      listLabel={S.downloads.list}
      expanded={expanded}
      onToggle={() => downloadsStore.setState({ expanded: !expanded })}
      toggleLabel={expanded ? S.downloads.collapse : S.downloads.expand}
      onClose={() => downloadsStore.setState({ visible: false })}
      closeLabel={S.downloads.close}
      clear={
        anyFinished ? { label: S.downloads.clearFinished, onClick: downloads.clearFinished } : null
      }
    />
  );
}
