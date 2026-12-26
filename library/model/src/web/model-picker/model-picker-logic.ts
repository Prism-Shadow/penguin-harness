/**
 * Pure logic behind the model picker (model-picker-panel.tsx), kept out of the component so the
 * node-only test suite can pin it without a DOM:
 *
 * - which models the picker holds, grouped by provider: the ones with a key (plus the selected and
 *   the default one), and apart from them the ones without (visibleChatModels' rule);
 * - what each view lists, as one flat run of items: everything with the recent models first, one
 *   provider, the models without a key, or what a search finds;
 * - which marks a row wears, and which columns the rows of a view need;
 * - where each item stands, so that only the ones in sight are drawn;
 * - what a key does, and where it takes the highlight.
 *
 * `modelLabel` lives here too (model-select.tsx re-exports it for its existing importers), so
 * the panel and the triggers share it without importing each other.
 */
import type { ModelProviderInfo } from "../../model-catalog/index";
import type { ModelInfo } from "@prismshadow/penguin-server/api";
import {
  discountedPrice,
  groupModelRows,
  hasConfiguredKey,
  isFreeModel,
  modelKey,
  sameModelRef,
  visibleChatModels,
  ModelCredentialRowLike,
  ModelRefValue,
  ModelRowLike,
  modelTags,
  ModelTag,
} from "@prismshadow/penguin-web/internal";
/**
 * Display label for a model: the display name, or falls back to the upstream id (model_id is
 * the raw field, no prefix parsing). Blank counts as absent — a name the user cleared is sent
 * as the empty string, which must read as the id rather than as an empty label.
 */
export function modelLabel(m: Pick<ModelRowLike, "displayName" | "modelId">): string {
  return m.displayName?.trim() || m.modelId;
}

/**
 * The words before a model's own name that say whose it is ("DeepSeek " in "DeepSeek V4.1 Flash"),
 * and the rest, for a place that may have room for the name alone. Only where the rest still names
 * the model by itself: it starts with a letter, and more follows ("Gemini 3.1 Pro" stays whole).
 */
export function splitFamily(label: string): [family: string, name: string] {
  const cut = /^\p{L}+ (?=\p{L}\S* \S)/u.exec(label)?.[0].length ?? 0;
  return [label.slice(0, cut), label.slice(cut)];
}

/** One provider group as the picker shows it: the entry on the left and the rows behind it. */
export interface PickerGroup<T> {
  /** The group key (the rows' `provider` field). */
  id: string;
  provider: ModelProviderInfo;
  rows: T[];
}

export interface PickerScope {
  selected?: ModelRefValue | null;
  defaultModel?: ModelRefValue | null;
  /** The models page's stored group order (loadModelGroupOrder); empty = catalog order. */
  groupOrder?: readonly string[];
  /** A tool binding's picker: its tool models are listed (visibleChatModels' `tools`). */
  tools?: boolean;
}

/** Everything one picker can offer, in the user's group order. */
export interface PickerCatalog<T> {
  /** The models that can run (and the selected and default ones, whatever their key). */
  groups: PickerGroup<T>[];
  /** The rest: models with no key behind them. */
  keyless: PickerGroup<T>[];
  /** Whether any model has a key at all; without one, `groups` holds every model. */
  keyed: boolean;
}

const regroup = <T extends ModelCredentialRowLike>(
  rows: T[],
  groupOrder: readonly string[] | undefined,
): PickerGroup<T>[] =>
  groupModelRows(rows, "", groupOrder ?? [])
    .filter((g) => g.rows.length > 0)
    .map((g) => ({ id: g.provider.id, provider: g.provider, rows: g.rows }));

export function pickerCatalog<T extends ModelCredentialRowLike>(
  models: T[],
  { selected = null, defaultModel = null, groupOrder, tools = false }: PickerScope,
): PickerCatalog<T> {
  const options = {
    query: "",
    selected,
    defaultModel,
    tools,
    ...(groupOrder !== undefined ? { groupOrder } : {}),
  };
  const shown = visibleChatModels(models, { ...options, showAll: false });
  const inGroups = new Set(shown);
  return {
    groups: regroup(shown, groupOrder),
    keyless: regroup(
      visibleChatModels(models, { ...options, showAll: true }).filter((m) => !inGroups.has(m)),
      groupOrder,
    ),
    keyed: shown.some(hasConfiguredKey),
  };
}

export const countOf = <T>(groups: readonly PickerGroup<T>[]): number =>
  groups.reduce((n, g) => n + g.rows.length, 0);

/**
 * The marks a picker row wears after its name — the models page's card marks (model-tags.ts),
 * read off the models endpoint's DTO: the Project default, vision (an unannotated entry counts
 * as supporting it, as everywhere else), fast mode, zero cost, and the saving in effect at
 * `now`. The vision proxy is left to the models page: it says nothing about which model to
 * chat with.
 */
export function pickerRowTags(
  m: Pick<
    ModelInfo,
    | "provider"
    | "modelId"
    | "vision"
    | "audio"
    | "fastMode"
    | "pricing"
    | "discount"
    | "offPeak"
    | "chatEligible"
  >,
  defaultModel: ModelRefValue | null | undefined,
  now: Date = new Date(),
): ModelTag[] {
  return modelTags({
    isDefault: sameModelRef(m, defaultModel),
    vision: m.vision !== false && m.chatEligible !== false,
    audio: m.audio === true && m.chatEligible !== false,
    fastMode: m.fastMode === true,
    free: isFreeModel(m.pricing),
    discount: discountedPrice(
      {
        provider: m.provider,
        modelId: m.modelId,
        ...(m.discount !== undefined ? { discount: m.discount } : {}),
        ...(m.offPeak !== undefined ? { offPeak: m.offPeak } : {}),
        ...m.pricing,
      },
      now,
    ),
  });
}

/** The query as the words a match must hold, in any order: "qwen 27b" finds "Qwen 3.8 27B". */
export function queryWords(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

/** Every word is in the model's name, its id, or its provider's id or name. */
export function matchesWords(
  row: ModelRowLike,
  providerLabel: string,
  words: readonly string[],
): boolean {
  const fields = [row.displayName ?? "", row.modelId, row.provider, providerLabel].map((f) =>
    f.toLowerCase(),
  );
  return words.every((w) => fields.some((f) => f.includes(w)));
}

/**
 * How well a row matches a query, lower is better: an exact name or id (0), a prefix (1), a
 * match at a word boundary (2), a match anywhere in the name or id (3), the words apart from each
 * other in the name or id (4), and a row that matches only through its provider's name (5). It
 * orders results and never filters them.
 */
export function matchRank(row: ModelRowLike, query: string): number {
  const q = query.trim().toLowerCase();
  if (!q) return 0;
  const words = queryWords(q);
  let best = 5;
  for (const field of [row.displayName?.trim() ?? "", row.modelId]) {
    const f = field.toLowerCase();
    if (!f) continue;
    if (f === q) return 0;
    if (f.startsWith(q)) best = Math.min(best, 1);
    else if (atWordBoundary(f, q)) best = Math.min(best, 2);
    else if (f.includes(q)) best = Math.min(best, 3);
    else if (words.every((w) => f.includes(w))) best = Math.min(best, 4);
  }
  return best;
}

/** Whether `q` occurs in `f` right after a separator ("mini" in `gpt-5-mini`). */
function atWordBoundary(f: string, q: string): boolean {
  for (let i = f.indexOf(q, 1); i > 0; i = f.indexOf(q, i + 1)) {
    if (/[\s\-_/.:]/.test(f[i - 1]!)) return true;
  }
  return false;
}

/** What a search finds in `groups`, best matches first; ties keep the library's order. */
export function searchGroups<T extends ModelRowLike>(
  groups: readonly PickerGroup<T>[],
  query: string,
): { model: T; group: PickerGroup<T> }[] {
  const words = queryWords(query);
  return groups
    .flatMap((group) =>
      group.rows
        .filter((m) => matchesWords(m, group.provider.label, words))
        .map((model) => ({ model, group, rank: matchRank(model, query) })),
    )
    .sort((a, b) => a.rank - b.rank)
    .map(({ model, group }) => ({ model, group }));
}

/** The two views beside the providers' own. No provider id starts with a NUL. */
export const ALL_VIEW = "\u0000all";
export const KEYLESS_VIEW = "\u0000keyless";

/** One line of the list. */
export type PickerItem<T> =
  | {
      kind: "heading";
      key: string;
      label: string;
      /** The provider whose key it offers to set. */ setup?: string;
    }
  | {
      kind: "model";
      key: string;
      model: T;
      group: PickerGroup<T>;
      /** It names its provider. */ mixed: boolean;
    }
  /** "Nothing chosen", where that is a choice. */
  | { kind: "clear"; key: string }
  /** The way to the models without a key, with how many there are (or match). */
  | { kind: "keyless"; key: string; count: number }
  /** The way back from them, where there is no left side. */
  | { kind: "back"; key: string }
  | { kind: "rule"; key: string };

/** The heading over what a search found: its count, and the provider it was narrowed to. */
export type MatchesHeading = (count: number, provider: string | null) => string;

/** How many recent models lead the list, and how long a list must be for them to be of use. */
const RECENT_SHOWN = 4;
const RECENT_FROM = 9;

/**
 * The lines of one view. With everything shown each model stands once: a recent one leads the list
 * and is left out of its group, whose own view is complete.
 */
export function pickerItems<T extends ModelCredentialRowLike>(
  { groups, keyless }: PickerCatalog<T>,
  {
    view,
    query,
    recent,
    clearable,
    words,
  }: {
    view: string;
    query: string;
    /** The recent models' keys, newest first. */
    recent: readonly string[];
    clearable: boolean;
    words: { recent: string; matches: MatchesHeading };
  },
): PickerItem<T>[] {
  const solo = groups.length < 2;
  const items: PickerItem<T>[] = [];
  const add = (group: PickerGroup<T>, rows: readonly T[], mixed = false) => {
    for (const model of rows)
      items.push({ kind: "model", key: modelKey(model), model, group, mixed });
  };
  if (query.trim() !== "") {
    const scope =
      view === ALL_VIEW
        ? groups
        : view === KEYLESS_VIEW
          ? keyless
          : groups.filter((g) => g.id === view);
    const found = searchGroups(scope, query);
    const only =
      view !== ALL_VIEW && view !== KEYLESS_VIEW ? (scope[0]?.provider.label ?? null) : null;
    if (found.length > 0) {
      items.push({ kind: "heading", key: "matches", label: words.matches(found.length, only) });
    }
    const mixed = only === null && !(solo && view === ALL_VIEW);
    for (const { model, group } of found) add(group, [model], mixed);
    const more = view === ALL_VIEW ? searchGroups(keyless, query).length : 0;
    if (more > 0) {
      if (items.length > 0) items.push({ kind: "rule", key: "rule" });
      items.push({ kind: "keyless", key: KEYLESS_VIEW, count: more });
    }
    return items;
  }
  if (view === KEYLESS_VIEW) {
    if (solo) items.push({ kind: "back", key: "back" });
    for (const g of keyless) {
      items.push({ kind: "heading", key: `heading:${g.id}`, label: g.provider.label, setup: g.id });
      add(g, g.rows);
    }
    return items;
  }
  if (view !== ALL_VIEW) {
    for (const g of groups.filter((g) => g.id === view)) {
      items.push({ kind: "heading", key: `heading:${g.id}`, label: g.provider.label });
      add(g, g.rows);
    }
    return items;
  }
  if (clearable) items.push({ kind: "clear", key: "clear" });
  const byKey = new Map(
    groups.flatMap((group) =>
      group.rows.map((model) => [modelKey(model), { model, group }] as const),
    ),
  );
  const lately =
    byKey.size < RECENT_FROM ? [] : recent.filter((key) => byKey.has(key)).slice(0, RECENT_SHOWN);
  if (lately.length > 0) {
    items.push({ kind: "heading", key: "recent", label: words.recent });
    for (const key of lately) add(byKey.get(key)!.group, [byKey.get(key)!.model], !solo);
  }
  const led = new Set(lately);
  for (const g of groups) {
    const rows = g.rows.filter((m) => !led.has(modelKey(m)));
    if (rows.length === 0) continue;
    if (!solo || lately.length > 0) {
      items.push({ kind: "heading", key: `heading:${g.id}`, label: g.provider.label });
    }
    add(g, rows);
  }
  if (solo && keyless.length > 0) {
    if (items.length > 0) items.push({ kind: "rule", key: "rule" });
    items.push({ kind: "keyless", key: KEYLESS_VIEW, count: countOf(keyless) });
  }
  return items;
}

/** The highlight can stand on it. */
export const canPick = <T>(item: PickerItem<T> | undefined): boolean =>
  item !== undefined && item.kind !== "heading" && item.kind !== "rule";

/**
 * Where the highlight stands in a view nobody has moved in yet: on the current model; with nothing
 * chosen, on the first model with a key, the one the user can actually run; else on the first line.
 * A search stands on its best match.
 */
export function openingItem<T extends ModelCredentialRowLike>(
  items: readonly PickerItem<T>[],
  value: ModelRefValue | null | undefined,
  searching = false,
): number {
  const first = items.findIndex(canPick);
  if (searching) return first;
  const at = items.findIndex((i) => i.kind === "model" && sameModelRef(i.model, value));
  if (at >= 0) return at;
  if (items[first]?.kind === "clear") return first;
  const keyed = items.findIndex((i) => i.kind === "model" && hasConfiguredKey(i.model));
  return keyed >= 0 ? keyed : first;
}

/** Names that stand more than once among rows that name their provider: the provider tells them apart. */
export function sharedNames<T extends ModelRowLike>(items: readonly PickerItem<T>[]): Set<string> {
  const seen = new Set<string>();
  const shared = new Set<string>();
  for (const item of items) {
    if (item.kind !== "model" || !item.mixed) continue;
    const name = modelLabel(item.model);
    (seen.has(name) ? shared : seen).add(name);
  }
  return shared;
}

/** Heights in spacing units, so they hold at every text size and in every theme. */
const HEADING = 7.5;
const RULE = 3;

/** Where each item starts and what they come to, in spacing units. */
export function layOut<T>(
  items: readonly PickerItem<T>[],
  row: number,
): { tops: number[]; heights: number[]; height: number } {
  const tops: number[] = [];
  const heights: number[] = [];
  let height = 0;
  for (const [i, item] of items.entries()) {
    const h =
      item.kind === "heading"
        ? i === 0
          ? HEADING - 1.5
          : HEADING
        : item.kind === "rule"
          ? RULE
          : row;
    tops.push(height);
    heights.push(h);
    height += h;
  }
  return { tops, heights, height };
}

/** The items between `from` and `to` (spacing units) with a few beside them: [first, last]. */
export function inSight(tops: readonly number[], from: number, to: number): [number, number] {
  const beside = 4;
  let first = tops.findIndex((top) => top > from);
  if (first < 0) first = tops.length;
  let last = first;
  while (last < tops.length && tops[last]! < to) last++;
  return [Math.max(0, first - 1 - beside), Math.min(tops.length - 1, last - 1 + beside)];
}

/** What a key does in the picker. */
export type PickerAction =
  "next" | "previous" | "first" | "last" | "pageDown" | "pageUp" | "nextGroup" | "previousGroup";

/** The list's keys as the search box sees them; Ctrl with n, j, p and k move as in a terminal. */
export function pickerAction(e: {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): PickerAction | null {
  switch (e.key) {
    case "ArrowDown":
      return e.metaKey ? "last" : e.altKey ? "nextGroup" : "next";
    case "ArrowUp":
      return e.metaKey ? "first" : e.altKey ? "previousGroup" : "previous";
    case "Home":
      return "first";
    case "End":
      return "last";
    case "PageDown":
      return "pageDown";
    case "PageUp":
      return "pageUp";
    case "n":
    case "j":
      return e.ctrlKey ? "next" : null;
    case "p":
    case "k":
      return e.ctrlKey ? "previous" : null;
    default:
      return null;
  }
}

/** A character typed, not a command: it belongs in the search box wherever the focus is. */
export const isTyping = (e: {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}): boolean => e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey;

/**
 * Where an action takes the highlight. One step wraps at the ends; a page and a group stop there.
 * `page` is how many lines a page holds.
 */
export function moveHighlight<T>(
  items: readonly PickerItem<T>[],
  from: number,
  action: PickerAction,
  page: number,
): number {
  const stops = items.flatMap((item, i) => (canPick(item) ? [i] : []));
  if (stops.length === 0) return -1;
  const at = stops.indexOf(from);
  const end = stops.length - 1;
  switch (action) {
    case "next":
      return stops[at === end ? 0 : at + 1]!;
    case "previous":
      return stops[at <= 0 ? end : at - 1]!;
    case "first":
      return stops[0]!;
    case "last":
      return stops[end]!;
    case "pageDown":
      return stops[Math.min(end, at + page)]!;
    case "pageUp":
      return stops[Math.max(0, at - page)]!;
    case "nextGroup":
    case "previousGroup": {
      // A group's first line is the one after a heading, a rule or nothing.
      const firsts = stops.filter((i) => i === 0 || !canPick(items[i - 1]));
      return action === "nextGroup"
        ? (firsts.find((i) => i > from) ?? stops[end]!)
        : (firsts.findLast((i) => i < from) ?? stops[0]!);
    }
  }
}

/**
 * The provider an ⌥1–9 (Alt+1–9 off macOS) chord goes to, as a 0-based index, or null when the
 * event is not such a chord.
 *
 * Not ⌘/Ctrl+1–9: browsers reserve those for switching tabs and handle them before the page,
 * so the chord would leave the app instead of moving the picker. Alt reaches the page. The
 * digit is read from `code`, not `key`, because on macOS Option+1 types "¡" — the physical key
 * is the only stable thing about the chord.
 */
export function groupShortcutIndex(e: {
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}): number | null {
  if (!e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return null;
  const m = /^Digit([1-9])$/.exec(e.code);
  return m === null ? null : Number(m[1]) - 1;
}
