/**
 * The "Remote machine apps" folder: where the App Center keeps every other machine's apps, so the grid
 * shows this machine's alone. It is the grid's last tile, shown only while the Project has other
 * machines (an administrator's view), and is not part of the arrangement: it cannot be moved,
 * renamed or ungrouped, and its apps are neither arranged nor moved out.
 *
 * Nothing is asked of a machine until the folder opens (use-app-center.ts, `remote`). Open, it is
 * a kit Popover beside its tile, as an arranged folder is (app-tile.tsx `FolderTile`), whose open
 * state is the page's (`?folder=~remote`), and lists one section per machine, its alias as the
 * heading: placeholder tiles while the machine is first asked, then its apps; a machine with none
 * says so in one quiet line. A machine out of reach says so in one quiet line too, above what the
 * tab last held of it (greyed, not opened); one whose read failed adds a retry link. Nothing here
 * is an error banner: one machine down is a fact about that machine.
 */
import type { ReactNode } from "react";
import {
  Button,
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
  Skeleton,
} from "@prismshadow/penguin-kit";
import { ServerIcon } from "lucide-react";
import { S } from "@prismshadow/penguin-web/internal";

import { folderPanelId, folderTriggerId, ICON_PX, TILE } from "./app-tile";
import { PhraseText } from "./phrase-text";
import { appKeyOf, type GridApp } from "./arrangement";
import type { MachineApps } from "./use-app-center";

/**
 * The folder's id in the address (`?folder=`) and its tile's: a `~` no arranged folder's id can
 * hold (`[A-Za-z0-9_-]`), so it never names one of the viewer's folders.
 */
export const REMOTE_FOLDER_ID = "~remote";

/** Three tiles a row inside the folder, as an arranged folder holds them. */
const MACHINE_GRID = "grid grid-cols-[repeat(3,minmax(0,--spacing(25)))] gap-1";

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
      <h3 className="flex min-w-0 items-center gap-1.5 px-2 text-xs font-medium text-muted-foreground">
        <ServerIcon aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{machine.label}</span>
      </h3>
      {line !== null && (
        <p className="flex items-center gap-2 px-2 text-xs text-muted-foreground">
          {line}
          {machine.state === "failed" && (
            <Button variant="link" size="sm" className="h-auto p-0" onClick={machine.retry}>
              {S.common.retry}
            </Button>
          )}
        </p>
      )}
      {machine.state === "loading" ? (
        <ul aria-label={S.appCenter.loading} className={MACHINE_GRID}>
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex flex-col items-center gap-2 p-2">
              <Skeleton className="size-12 rounded-xl" />
              <Skeleton className="h-3 w-12" />
            </li>
          ))}
        </ul>
      ) : (
        machine.apps.length > 0 && (
          <ul aria-label={machine.label} className={MACHINE_GRID}>
            {machine.apps.map((shortcut) =>
              tile({ type: "app", id: appKeyOf(shortcut), shortcut }),
            )}
          </ul>
        )
      )}
    </section>
  );
}

/**
 * The folder's tile and, open, its panel: a folder's square with the machines' glyph in it and its
 * name, opening a kit Popover with one section per machine.
 */
export function RemoteAppsFolder({
  machines,
  expanded,
  onExpandedChange,
  tile,
}: {
  machines: readonly MachineApps[];
  /** The folder is open: its Popover shows. */
  expanded: boolean;
  /** Opens or closes the folder (a press on the tile, Esc, a press outside). */
  onExpandedChange: (open: boolean) => void;
  /** Draws one app's tile, the way the grid draws it inside a folder. */
  tile: (app: GridApp) => ReactNode;
}) {
  const name = S.appCenter.remoteFolder;
  return (
    <li className="relative min-w-0" data-folder={REMOTE_FOLDER_ID}>
      <Popover
        open={expanded}
        onOpenChange={(open, details) => {
          // A press on another folder switches folders: that tile's own press opens it instead.
          const target = details.event?.target;
          if (
            !open &&
            details.reason === "outside-press" &&
            target instanceof Element &&
            target.closest("[data-folder]") !== null
          )
            return;
          onExpandedChange(open);
        }}
      >
        <PopoverTrigger
          render={
            // kit-native: a launcher tile is a plain button, as the kit's dock-start-page block draws it
            <button
              type="button"
              id={folderTriggerId(REMOTE_FOLDER_ID)}
              aria-label={S.appCenter.remoteFolderName(machines.length)}
              className={TILE}
            />
          }
        >
          <span
            className="flex items-center justify-center rounded-[22%] border border-border text-muted-foreground"
            style={{ width: ICON_PX, height: ICON_PX }}
          >
            <ServerIcon aria-hidden className="size-6" />
          </span>
          <span className="line-clamp-2 w-full text-sm leading-snug break-keep break-words">
            <PhraseText text={name} />
          </span>
        </PopoverTrigger>
        <PopoverContent
          id={folderPanelId(REMOTE_FOLDER_ID)}
          side="right"
          className="w-auto max-w-[calc(100vw-2rem)] p-2"
        >
          <PopoverHeader className="w-0 min-w-full px-2 pt-1">
            <PopoverTitle className="break-words">{name}</PopoverTitle>
          </PopoverHeader>
          {/* Its own context-menu target, so a right-click on its empty space is not the grid's. */}
          <div data-context-menu className="flex max-h-[70dvh] flex-col gap-4 overflow-y-auto">
            {machines.map((machine) => (
              <MachineSection key={machine.machineId} machine={machine} tile={tile} />
            ))}
          </div>
        </PopoverContent>
      </Popover>
    </li>
  );
}
