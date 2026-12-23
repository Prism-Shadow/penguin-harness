/**
 * What the model picker holds while it is open: the view (everything, one provider, the models
 * without a key), the search, the highlighted line and, worked out from them, the lines of the
 * list. It is reset once the popup has closed, so every opening starts on the current model.
 */
import { useCallback, useMemo, useState } from "react";
import type { ModelInfo, ModelRefDto } from "@prismshadow/penguin-server/api";
import {
  S,
  loadModelGroupOrder,
  loadRecentModels,
  useProjectIfAny,
} from "@prismshadow/penguin-web/internal";
import {
  ALL_VIEW,
  KEYLESS_VIEW,
  canPick,
  countOf,
  layOut,
  openingItem,
  pickerCatalog,
  pickerItems,
  searchGroups,
  type PickerCatalog,
  type PickerItem,
} from "./model-picker-logic";

/** What the picker takes from its host, whichever popup draws it. */
export interface ModelPickerOptions {
  /** Workbenches may open outside the main ProjectProvider. */
  projectId?: string;
  models: ModelInfo[];
  /** `tool`: a tool binding's candidates, whose tool models are listed; `chat` leaves them out. */
  purpose?: "chat" | "tool";
  /** Offers a line that removes the assignment; absent where an empty value is no choice. */
  onClear?: () => void;
  /** That line's words, where removing the assignment means something more specific. */
  clearLabel?: string;
  /** Currently selected (provider, modelId) pair; null = not yet chosen. */
  value: ModelRefDto | null;
  defaultModel?: ModelRefDto;
  /** Opens the Models page; defaults to navigating to `/models`. */
  onOpenModels?: () => void;
  /**
   * The picker fills in something that leaving would lose (a form): it offers no way to the Models
   * page, except where there is nothing to choose.
   */
  stay?: boolean;
  /** Why no other model can be chosen now: said over the list, whose models are then off. */
  held?: string;
}

const NOTHING: PickerCatalog<ModelInfo> = { groups: [], keyless: [], keyed: true };

/** One number per entry of the left side. */
function countEach(
  catalog: PickerCatalog<ModelInfo>,
  count: (groups: PickerCatalog<ModelInfo>["groups"]) => number,
): Map<string, number> {
  const by = new Map(catalog.groups.map((g) => [g.id, count([g])]));
  by.set(
    ALL_VIEW,
    [...by.values()].reduce((a, b) => a + b, 0),
  );
  return by.set(KEYLESS_VIEW, count(catalog.keyless));
}

/** A line's height in spacing units, under a pointer and under a finger. */
export const ROW = { popup: 8, sheet: 10 } as const;

export function useModelPicker({
  open,
  projectId: explicitProjectId,
  models,
  purpose = "chat",
  value,
  defaultModel,
  onClear,
}: Pick<
  ModelPickerOptions,
  "projectId" | "models" | "purpose" | "value" | "defaultModel" | "onClear"
> & {
  /** The popup is open. The list is worked out only while it is, or while it is still closing. */
  open: boolean;
}) {
  // Shown from the opening until the closing has finished (reset), so the list does not empty
  // while the popup fades out; a closed picker beside the composer costs nothing per keystroke.
  const [shown, setShown] = useState(open);
  if (open && !shown) setShown(true);
  const live = open || shown;
  const project = useProjectIfAny();
  const projectId = explicitProjectId ?? project?.currentProject?.projectId ?? null;

  const [query, setQueryState] = useState("");
  /** The view the left side stands on, and the one a search is narrowed to. */
  const [view, setView] = useState(ALL_VIEW);
  const [scope, setScope] = useState(ALL_VIEW);
  /** The highlighted line's key; null until the keyboard or the pointer moves it. */
  const [highlight, setHighlight] = useState<string | null>(null);
  /** Bumped whenever the highlight should come into view, with how. */
  const [reveal, setReveal] = useState<{ n: number; how: "center" | "top" }>({
    n: 0,
    how: "center",
  });

  // The Models page's group order and the recent models are read once per opening, so what changed
  // meanwhile shows without a reload and nothing moves while the picker is open.
  const stored = useMemo(
    () =>
      live
        ? { order: loadModelGroupOrder(projectId), recent: loadRecentModels(projectId) }
        : { order: [], recent: [] },
    [live, projectId],
  );
  const catalog = useMemo(
    () =>
      live
        ? pickerCatalog(models, {
            selected: value,
            defaultModel: defaultModel ?? null,
            groupOrder: stored.order,
            tools: purpose === "tool",
          })
        : NOTHING,
    [live, models, value, defaultModel, stored, purpose],
  );
  const solo = catalog.groups.length < 2;
  const searching = query.trim() !== "";
  const known = (id: string) =>
    id === ALL_VIEW ||
    (id === KEYLESS_VIEW ? catalog.keyless.length > 0 : catalog.groups.some((g) => g.id === id));
  const asked = searching ? scope : view;
  const current = known(asked) ? asked : ALL_VIEW;
  const clearable = onClear !== undefined;
  const items = useMemo<PickerItem<ModelInfo>[]>(
    () =>
      pickerItems(catalog, {
        view: current,
        query,
        recent: purpose === "chat" ? stored.recent : [],
        clearable,
        words: {
          recent: S.modelPicker.recent,
          matches: (n, provider) =>
            provider !== null
              ? S.modelPicker.matchesIn(n, provider)
              : solo
                ? S.modelPicker.matches(n)
                : S.modelPicker.matchesInAll(n),
        },
      }),
    [catalog, current, query, purpose, stored, clearable, solo],
  );
  /** How many models each entry on the left holds, and, in a search, how many of them match. */
  const totals = useMemo(() => countEach(catalog, countOf), [catalog]);
  const counts = useMemo(
    () => (searching ? countEach(catalog, (groups) => searchGroups(groups, query).length) : totals),
    [catalog, searching, query, totals],
  );

  const moved = highlight === null ? -1 : items.findIndex((i) => i.key === highlight && canPick(i));
  const active = moved >= 0 ? moved : openingItem(items, value, searching);

  /**
   * How tall the list stands, in spacing units, settled as it opens: a search or another provider
   * changes what is in it, never its size. Null until there is something to list.
   */
  const [settled, setSettled] = useState<{ popup: number; sheet: number } | null>(null);
  if (live && settled === null && (items.length > 0 || !catalog.keyed)) {
    // With one or two models there is still room to say that a search found none.
    const least = solo && catalog.keyless.length === 0 ? 13 : 38;
    const rail = solo ? 0 : (catalog.groups.length + 2) * (ROW.popup + 0.25);
    const body = (row: number, beside: number) =>
      Math.min(88, Math.max(least, beside, layOut(items, row).height) + 3);
    setSettled({ popup: body(ROW.popup, rail), sheet: body(ROW.sheet, 0) });
  }

  const reset = useCallback(() => {
    setQueryState("");
    setView(ALL_VIEW);
    setScope(ALL_VIEW);
    setHighlight(null);
    setShown(false);
    setSettled(null);
    setReveal((r) => ({ n: r.n + 1, how: "center" }));
  }, []);

  /** Goes to an entry of the left side; in a search, narrows it to that entry. */
  const go = useCallback(
    (next: string) => {
      if (searching) setScope(next);
      else setView(next);
      setHighlight(null);
      setReveal((r) => ({ n: r.n + 1, how: "center" }));
    },
    [searching],
  );

  return {
    projectId,
    catalog,
    solo,
    query,
    /** Typing goes through every provider again, whichever the last search was narrowed to. */
    setQuery: (next: string) => {
      setQueryState(next);
      setScope(ALL_VIEW);
      setHighlight(null);
      setReveal((r) => ({ n: r.n + 1, how: next.trim() === "" ? "center" : "top" }));
    },
    searching,
    view: current,
    setView: go,
    items,
    counts,
    totals,
    active,
    /** Moves the highlight and leaves the list where it is, as the pointer needs it. */
    setActive: (index: number) => {
      const item = items[index];
      if (item !== undefined) setHighlight(item.key);
    },
    /** Someone has moved in the list since it opened or changed. */
    moved: moved >= 0,
    reveal,
    settled,
    reset,
  };
}

export type ModelPicker = ReturnType<typeof useModelPicker>;
