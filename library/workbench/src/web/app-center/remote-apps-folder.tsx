/**
 * The "Remote machine apps" folder: where the App Center keeps every other machine's apps, so the grid
 * shows this machine's alone. It is the grid's last tile, shown only while the Project has other
 * machines (an administrator's view), and is not part of the arrangement: it cannot be moved,
 * renamed or ungrouped, and its apps are neither arranged nor moved out.
 *
 * Nothing is asked of a machine until the folder opens (use-app-center.ts, `remote`). Open, it
 * unfolds from its tile like any folder (`UnfoldSurface`) and lists one section per machine, its
 * alias as the heading: placeholder tiles while the machine is first asked, then its apps; a
 * machine with none says so in one quiet line. A machine out of reach says so in one quiet line
 * too, above what the tab last held of it (greyed, not opened); one whose read failed adds a
 * retry link. Nothing here is an error banner: one machine down is a fact about that machine.
 */
import type { ReactNode } from "react";
import {
  AppIconShape,
  Button,
  GlyphIcon,
  ICONS,
  LaunchTile,
  Skeleton,
  UnfoldSurface,
} from "@prismshadow/penguin-ui";
import { S } from "@prismshadow/penguin-web/internal";

import { folderPanelId, folderTriggerId } from "./app-tile";
import { appKeyOf, type GridApp } from "./arrangement";
import type { MachineApps } from "./use-app-center";

/**
 * The folder's id in the address (`?folder=`) and its tile's: a `~` no arranged folder's id can
 * hold (`[A-Za-z0-9_-]`), so it never names one of the viewer's folders.
 */
export const REMOTE_FOLDER_ID = "~remote";

/** The folder's tile: a folder's square with the machines' glyph in it, and its name. */
export function RemoteFolderTile({
  count,
  expanded,
  onOpen,
}: {
  /** How many machines it holds. */
  count: number;
  expanded: boolean;
  onOpen: () => void;
}) {
  const name = S.appCenter.remoteFolder;
  return (
    <li className="relative" data-folder={REMOTE_FOLDER_ID}>
      <LaunchTile
        id={folderTriggerId(REMOTE_FOLDER_ID)}
        aria-expanded={expanded}
        aria-controls={expanded ? folderPanelId(REMOTE_FOLDER_ID) : undefined}
        aria-label={S.appCenter.remoteFolderTip(count)}
        data-tooltip={S.appCenter.remoteFolderTip(count)}
        onClick={onOpen}
        icon={
          <AppIconShape
            data-unfold-from
            className="flex items-center justify-center bg-fg/10 text-fg-muted"
          >
            <GlyphIcon d={ICONS.server} size={24} />
          </AppIconShape>
        }
        name={name}
      />
    </li>
  );
}

/** One machine's section: its alias, then its apps or the one line that says why there are none. */
function MachineSection({
  machine,
  tile,
}: {
  machine: MachineApps;
  tile: (app: GridApp) => ReactNode;
}) {
  const line =
    machine.state === "offline"
      ? S.appCenter.remoteOffline
      : machine.state === "failed"
        ? S.appCenter.remoteFailed
        : machine.state === "ready" && machine.apps.length === 0
          ? S.appCenter.remoteEmpty
          : null;
  return (
    <section
      aria-label={machine.label}
      aria-busy={machine.state === "loading" || undefined}
      data-machine={machine.machineId}
      data-state={machine.state}
      className="flex flex-col gap-1"
    >
      <h3 className="truncate px-2 text-xs font-medium text-fg-muted">{machine.label}</h3>
      {line !== null && (
        <p data-unfold-fade className="flex items-center gap-2 px-2 text-xs text-fg-subtle">
          {line}
          {machine.state === "failed" && (
            <Button variant="link" size="sm" onClick={machine.retry}>
              {S.common.retry}
            </Button>
          )}
        </p>
      )}
      {machine.state === "loading" ? (
        <ul aria-label={S.appCenter.loading} className="grid grid-cols-3 gap-1 sm:gap-2">
          {[0, 1, 2].map((i) => (
            <li key={i} data-unfold-fade className="flex flex-col items-center gap-2 p-2">
              <AppIconShape>
                <Skeleton className="size-full" />
              </AppIconShape>
              <Skeleton className="h-3 w-12" />
            </li>
          ))}
        </ul>
      ) : (
        machine.apps.length > 0 && (
          <ul aria-label={machine.label} className="grid grid-cols-3 gap-1 sm:gap-2">
            {machine.apps.map((shortcut) =>
              tile({ type: "app", id: appKeyOf(shortcut), shortcut }),
            )}
          </ul>
        )
      )}
    </section>
  );
}

/** The open folder: one section per machine, unfolded in place from the folder's tile. */
export function RemoteAppsPanel({
  machines,
  open,
  onClose,
  onExited,
  tile,
}: {
  machines: readonly MachineApps[];
  open: boolean;
  onClose: () => void;
  onExited: () => void;
  /** Draws one app's tile, the way the grid draws it inside a folder. */
  tile: (app: GridApp) => ReactNode;
}) {
  return (
    <UnfoldSurface
      id={folderPanelId(REMOTE_FOLDER_ID)}
      open={open}
      triggerId={folderTriggerId(REMOTE_FOLDER_ID)}
      title={S.appCenter.remoteFolder}
      backLabel={S.appCenter.menu.back}
      onClose={onClose}
      onExited={onExited}
      keepOpenWithin="[data-folder]"
      data-context-menu
    >
      <div className="flex flex-col gap-4 p-2 sm:p-3">
        {machines.map((machine) => (
          <MachineSection key={machine.machineId} machine={machine} tile={tile} />
        ))}
      </div>
    </UnfoldSurface>
  );
}
