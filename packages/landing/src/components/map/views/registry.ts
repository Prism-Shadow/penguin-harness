/** Every view with its data: the first one is on the page from the start, the others load when opened. */
import { useEffect, useState } from "react";
import type { ComponentType } from "react";
import { architecture } from "../../../lib/map/views/architecture";
import type { ViewData, ViewId, ViewProps } from "../../../lib/map/views/types";
import { ArchitectureView } from "./architecture";

export interface LoadedView {
  data: ViewData;
  View: ComponentType<ViewProps>;
}

const LOADERS: Record<Exclude<ViewId, "architecture">, () => Promise<LoadedView>> = {
  runtime: () =>
    Promise.all([import("../../../lib/map/views/runtime"), import("./runtime")]).then(
      ([{ runtime: data }, { RuntimeView: View }]) => ({ data, View }),
    ),
  task: () =>
    Promise.all([import("../../../lib/map/views/task"), import("./task")]).then(
      ([{ task: data }, { TaskView: View }]) => ({ data, View }),
    ),
  code: () =>
    Promise.all([import("../../../lib/map/views/code"), import("./code")]).then(
      ([{ code: data }, { CodeView: View }]) => ({ data, View }),
    ),
  ecosystem: () =>
    Promise.all([import("../../../lib/map/views/ecosystem"), import("./ecosystem")]).then(
      ([{ ecosystem: data }, { EcosystemView: View }]) => ({ data, View }),
    ),
  release: () =>
    Promise.all([import("../../../lib/map/views/release"), import("./release")]).then(
      ([{ release: data }, { ReleaseView: View }]) => ({ data, View }),
    ),
  conventions: () =>
    Promise.all([import("../../../lib/map/views/conventions"), import("./conventions")]).then(
      ([{ conventions: data }, { ConventionsView: View }]) => ({ data, View }),
    ),
};

// Kept for the visit, so that a view opened before is there at once.
const loaded = new Map<ViewId, LoadedView>([
  ["architecture", { data: architecture, View: ArchitectureView }],
]);

export async function loadView(id: ViewId): Promise<LoadedView> {
  const known = loaded.get(id);
  if (known) return known;
  const view = await LOADERS[id as keyof typeof LOADERS]();
  loaded.set(id, view);
  return view;
}

/** The view to show, or null while it loads. */
export function useView(id: ViewId): LoadedView | null {
  const [, setLoads] = useState(0);
  useEffect(() => {
    if (loaded.has(id)) return;
    let left = false;
    // A chunk that fails to load reloads the page (main.tsx): nothing to handle here.
    loadView(id).then(
      () => !left && setLoads((count) => count + 1),
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [id]);
  return loaded.get(id) ?? null;
}
