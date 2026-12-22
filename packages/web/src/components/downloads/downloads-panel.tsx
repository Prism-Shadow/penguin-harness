/**
 * The download panel bound to the app's download list (lib/downloads/): the shared UI package's
 * small window floating in the bottom-right corner, which the corner column
 * (web-app/corner-stack.tsx) stands under the long operations' progress cards — over the page and
 * clear of the composer, never taking room from the page. It is there while someone is signed
 * in, the list has rows and the panel is open: every new download opens it, the close cross hides
 * it until the next one, and the account menu's Downloads row and the command palette bring it
 * back while the list has rows. Each row's actions follow where it stands — Cancel while it
 * moves or waits; Retry once it stopped short; Open (and, in the desktop shell, Show in folder)
 * once it landed; Remove once it is over.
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

/** Opens the panel again after it was closed (the account menu's row, the palette). */
export const showDownloads = (): void => downloadsStore.setState({ visible: true });

/** Whether the list has rows: the condition for every way back to a closed panel. */
export function useDownloadsListed(): boolean {
  return useDownloads((s) => s.items.length > 0);
}

/** Whether the panel is on screen: someone signed in, rows in the list, and the panel open. */
export function useDownloadsPanelShown(): boolean {
  const { user } = useAuth();
  const listed = useDownloadsListed();
  const visible = useDownloads((s) => s.visible);
  return user !== null && listed && visible;
}

/** The command palette's way back to a closed panel, offered while the list has rows. */
export function useDownloadsPalette(): void {
  const { user } = useAuth();
  const listed = useDownloadsListed();
  const palette = useMemo<readonly PaletteAction[]>(
    () =>
      listed
        ? [
            {
              id: "downloads.show",
              label: S.downloads.showPanel,
              keywords: ["downloads"],
              run: showDownloads,
            },
          ]
        : NO_ACTIONS,
    [listed],
  );
  usePaletteActions(user ? palette : NO_ACTIONS);
}

/** The panel itself, for the caller that decided it is shown (useDownloadsPanelShown). */
export function DownloadsPanel() {
  const items = useDownloads((s) => s.items);
  const latest = useDownloads((s) => s.latest);
  const running = items.filter((item) => item.state === "running").length;
  const waiting = items.filter((item) => item.state === "waiting").length;
  const anyFinished = items.some((item) => FINISHED.has(item.state));
  return (
    <DownloadPanel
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
}
