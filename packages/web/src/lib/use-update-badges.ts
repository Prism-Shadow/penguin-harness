/**
 * The live badges, read by every anchor on the five trails: the mobile menu button, the
 * Agents and App Center nav entries in both the pinned sidebar and the rail, the system apps' App Center tiles (system-app-notes.ts carries the
 * Plugins, Models and Cost Center trails there), and the pages that clear each trail.
 *
 * One owner activates the fetches. The sidebar badges' module (the models feature's
 * main-sidebar-badges.module.ts) mounts one for the signed-in session that calls this with
 * `eager` on, which is what makes a badge appear on a fresh load at all — the pages stay passive and read the shared
 * caches (`use-version-info.ts`, `use-desktop-update.ts`, `use-project-todos.ts`, and the
 * dismissal markers in `todo-dismissals.ts`), which push every consumer when a result lands.
 * All of them are module level, so "eager" still costs one request per browser session per
 * Project, and all of them are fail-soft: an unreachable check leaves every gate closed and
 * says nothing.
 *
 * The gates themselves are pure and unit tested in `update-badges.ts` and `todo-badges.ts`;
 * this file only wires them to the stores and turns each into localized copy. Two rules it
 * enforces on the way, both of them the same rule: a badge only appears where the user can
 * reach a control. The desktop window updates through the shell, so a newer server release
 * raises nothing there, and a member on a server cannot fetch a release, so it raises nothing
 * for them either; syncing presets is owner-only, so a member never sees the Models trail (and
 * `use-project-todos.ts` does not even make that request).
 */
import { useMemo } from "react";
import { S } from "./strings";
import { joinedNote, type NavNote } from "./nav-note";
import { useUpdateFlow } from "./use-update-flow";
import { useVersionInfo } from "./use-version-info";
import {
  badgeCount,
  badgeNote,
  onlyUpdates,
  softwareUpdate,
  type BadgeSource,
  type SoftwareUpdate,
  type UpdateBadgeNote,
} from "./update-badges";

import {
  kernelUpdateTodo,
  pluginUpdateTodo,
  presetUpdateTodo,
  raisedTodo,
  unexpectedErrorTodo,
  type Todo,
  type TodoKey,
} from "./todo-badges";

import { useTodoDismissals } from "./todo-dismissals";
import { useProjectTodos } from "./use-project-todos";
import { catalogDelta } from "./model-catalog-sync";
import { usePluginModuleRequests } from "./plugin-modules";
import { useProject } from "../state/project";

/**
 * The routes whose page clears a trail: the Agents page, whose nav entry carries its count, and
 * three system apps' pages (lib/system-apps.ts), whose counts ride on the App Center's entry and on
 * each app's tile (system-app-notes.ts).
 */
export type BadgedRoute = "/agents" | "/plugins" | "/models" | "/usage";

export interface UpdateBadges {
  /** A software update this mode can act on, or null. It has no anchor of its own (the update button beside the account is that); it counts toward `any` and `note`. */
  software: SoftwareUpdate | null;
  /** What waits on each trail's route (see {@link BadgedRoute}); a route absent from the map has nothing. */
  navNotes: Partial<Record<BadgedRoute, NavNote>>;
  /** The raised to-do of each dismissible trail, for the page that clears it; absent when down. */
  todos: Partial<Record<TodoKey, Todo>>;
  /**
   * The presets "Add new models" would add, whether or not the models trail was dismissed: the
   * button that adds them stays while there are any, and a dismissal only puts the dot and the
   * notice down. Null when there are none, or before the saved table has been read.
   */
  presetDelta: Todo | null;
  /** What an anchor covering everything says — a combined case names none of them. Null when there is nothing. */
  note: NavNote | null;
}

/**
 * `admin` is the viewer being the server's administrator: the eager owner then also reads the
 * members' requests to run a plugin's server module that wait (lib/plugin-modules.ts), which the
 * Plugins dot counts — a trail that clears itself once they are decided, so there is nothing to
 * dismiss. A passive instance counts what that read holds; for anyone else nothing reads it.
 */
export function useUpdateBadges(eager = false, admin = false): UpdateBadges {
  const { agents, currentProject } = useProject();
  const projectId = currentProject?.projectId ?? null;
  // Syncing presets is owner-only, so that trail has no control at its end for a member.
  const ownsProject = currentProject?.role === "owner";
  // The eager instance is what fetches the version and the release check on load at all; the
  // flow below reads the same cache. The shell's snapshot is refreshed once on load by the
  // flow's owner (the App info dialog), so a release offered or downloaded before this load
  // shows up without the user opening anything.
  useVersionInfo(eager);
  const { flow } = useUpdateFlow();
  const probes = useProjectTodos(projectId, eager, ownsProject);
  const dismissed = useTodoDismissals(projectId, eager);

  const software = softwareUpdate(flow);

  // Memoized on the cached response's identity: this walks the whole built-in catalog, and the
  // hook re-runs on every render of the pages that read it (a keystroke in the model search box).
  const presetTodo = useMemo(
    () => (probes.models === null ? null : presetUpdateTodo(catalogDelta(probes.models.models))),
    [probes.models],
  );
  // Markers still in flight (`null`) close every gate: raising a dot and putting it down a
  // moment later, on a trail the user had already dealt with, is worse than a late dot.
  const raise = (todo: Todo | null, key: TodoKey): Todo | null =>
    dismissed === null ? null : raisedTodo(todo, dismissed[key] ?? null);
  // The kernel trail is dismissible like the other three: an Agent can be deliberately left on
  // the generation it was tuned against, and the page notice that says so needs a way down.
  const kernelTodo = raise(kernelUpdateTodo(agents), "agents");
  const plugins = raise(pluginUpdateTodo(agents), "plugins");
  const models = raise(presetTodo, "models");
  const errors = raise(
    probes.errors === null ? null : unexpectedErrorTodo(probes.errors),
    "errors",
  );
  const waitingModules = usePluginModuleRequests(null, admin && eager).value?.pending ?? 0;

  // Every raised source, in the order the trails appear in the nav. `badgeNote` reads the list;
  // the per-route map below is what each individual anchor says.
  const sources: BadgeSource[] = [];
  if (software !== null) sources.push(software);
  if (kernelTodo !== null) sources.push({ kind: "kernel", count: kernelTodo.count });
  if (plugins !== null) sources.push({ kind: "plugins", count: plugins.count });
  if (models !== null) sources.push({ kind: "models", count: models.count });
  if (errors !== null) sources.push({ kind: "errors", count: errors.count });
  if (waitingModules > 0) sources.push({ kind: "moduleRequests", count: waitingModules });

  const update = (text: string, count: number): NavNote => ({ text, count, updates: true });
  const waiting = (text: string, count: number): NavNote => ({ text, count, updates: false });
  const navNotes: Partial<Record<BadgedRoute, NavNote>> = {};
  if (kernelTodo !== null)
    navNotes["/agents"] = update(S.agent.kernelOutdatedHint, kernelTodo.count);
  const pluginsNote = joinedNote([
    ...(plugins !== null ? [update(S.todo.pluginUpdates(plugins.count), plugins.count)] : []),
    ...(waitingModules > 0
      ? [waiting(S.plugins.moduleRequestsNotice(waitingModules), waitingModules)]
      : []),
  ]);
  if (pluginsNote !== null) navNotes["/plugins"] = pluginsNote;
  // One button adds them all (badgeCount).
  if (models !== null) navNotes["/models"] = update(S.todo.presetUpdates(models.count), 1);
  if (errors !== null)
    navNotes["/usage"] = waiting(S.todo.unexpectedErrors(errors.count), errors.count);

  return {
    software,
    navNotes,
    todos: {
      ...(kernelTodo !== null ? { agents: kernelTodo } : {}),
      ...(plugins !== null ? { plugins } : {}),
      ...(models !== null ? { models } : {}),
      ...(errors !== null ? { errors } : {}),
    },
    presetDelta: presetTodo,
    note: combinedNote(sources),
  };
}

/**
 * The note one route's trail carries, or null. Routes off every trail are simply absent from
 * the map, so the lookup widens the key type rather than each caller asserting its own route
 * into {@link BadgedRoute} — the nav rows and the system apps are built from the page table and
 * only ever hold strings.
 */
export function navNoteFor(badges: UpdateBadges, route: string): NavNote | null {
  return (badges.navNotes as Partial<Record<string, NavNote>>)[route] ?? null;
}

/** The note over every source, or null when none is raised. */
function combinedNote(sources: readonly BadgeSource[]): NavNote | null {
  const text = noteText(badgeNote(sources));
  if (text === null) return null;
  return { text, count: badgeCount(sources), updates: onlyUpdates(sources) };
}

/**
 * The localized sentence for one note. Read at call time, never hoisted: `S` is a live binding
 * swapped on locale change.
 */
function noteText(note: UpdateBadgeNote): string | null {
  switch (note.kind) {
    case "none":
      return null;
    case "available":
      return S.update.newVersion(note.version);
    case "ready":
      return S.update.restartToUpdate(note.version);
    case "kernel":
      return S.agent.kernelOutdatedHint;
    case "plugins":
      return S.todo.pluginUpdates(note.count);
    case "models":
      return S.todo.presetUpdates(note.count);
    case "errors":
      return S.todo.unexpectedErrors(note.count);
    case "moduleRequests":
      return S.plugins.moduleRequestsNotice(note.count);
    default:
      return note.updatesOnly ? S.update.updatesAvailable : S.todo.pending;
  }
}
