/**
 * What waits on the system apps' pages (06 「角标」, PRFC-0033). A trail that ends on a system app's
 * page (a plugin update on Plugins, new presets on Models, unexpected errors on the Cost Center)
 * has no nav row of its own: its count is part of the App Center's nav entry's, then on the app's
 * tile, then on the page's notice, which is where it is cleared. The entry's hint joins the apps'
 * sentences; each tile says its own. Nothing here names the apps: a system app whose path
 * is a trail's route (use-update-badges.ts) carries that trail's sentence.
 */
import type { NavNote } from "./nav-note";
import { useSystemApps, type SystemApp } from "./system-apps";
import { navNoteFor, useUpdateBadges, type UpdateBadges } from "./use-update-badges";

/** What waits on each system app's page by its key, in the apps' order; an app with nothing waiting is absent. */
export function systemAppNotesOf(
  badges: UpdateBadges,
  apps: readonly SystemApp[],
): ReadonlyMap<string, NavNote> {
  const notes = new Map<string, NavNote>();
  for (const app of apps) {
    const note = navNoteFor(badges, app.path);
    if (note !== null) notes.set(app.key, note);
  }
  return notes;
}

/** What waits on the system apps' pages, for the signed-in viewer (passive: the badges' owner fetches). */
export function useSystemAppNavNotes(): ReadonlyMap<string, NavNote> {
  return systemAppNotesOf(useUpdateBadges(), useSystemApps());
}

/** The same as sentences alone, which the App Center's cards say. */
export function useSystemAppNotes(): ReadonlyMap<string, string> {
  return new Map([...useSystemAppNavNotes()].map(([key, note]) => [key, note.text]));
}
