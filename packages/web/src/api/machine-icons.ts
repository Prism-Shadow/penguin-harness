/**
 * Icons in a machine's answers. A listing names an icon by a path on the server that answered
 * (`/api/…?rev=`), and an `<img>` asks this page's own origin, so an answer that came from a
 * machine names an image on THAT machine: its icons — the mark (`icon`) and the full-colour one
 * (`colorIcon`) alike — are re-rooted onto the machine's same-origin proxy (`/server/<id>/api/…`,
 * lib/server-context.ts), the path every other call to it takes. Where the proxy cannot serve
 * one, the image fails to load and the kind's glyph shows.
 */
import type { IconRef } from "@prismshadow/penguin-server/api";
import { apiUrl } from "../lib/server-context";

/** An icon re-rooted onto `machineId`. */
function onMachine(icon: IconRef, machineId: string): IconRef {
  return { ...icon, url: apiUrl(icon.url, machineId) };
}

/** The items with their icons re-rooted onto `machineId`; as they are for this server (null). */
export function iconsOn<T extends { icon?: IconRef; colorIcon?: IconRef }>(
  items: readonly T[],
  machineId: string | null,
): T[] {
  if (machineId === null) return [...items];
  return items.map((item) =>
    item.icon === undefined && item.colorIcon === undefined
      ? item
      : {
          ...item,
          ...(item.icon !== undefined ? { icon: onMachine(item.icon, machineId) } : {}),
          ...(item.colorIcon !== undefined
            ? { colorIcon: onMachine(item.colorIcon, machineId) }
            : {}),
        },
  );
}
