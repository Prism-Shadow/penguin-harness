/**
 * PenguinHarness RFC catalog bindings over `artspec/browser`:
 * wires `rfcs/*.md`, `virtual:penguin-rfc-prs`, Penguin's taxonomy (`RFC_TREE_SPEC`),
 * and historical slug aliases (`RFC_SLUG_ALIASES`).
 */
import { prs as rawPrRecords } from "virtual:penguin-rfc-prs";
import {
  buildRfcDiffSources as artspecBuildRfcDiffSources,
  buildRfcIndex as artspecBuildRfcIndex,
  buildRfcSearchRecords as artspecBuildRfcSearchRecords,
  buildRfcTreeFromSpec,
  collapsibleRfcTreeKeys as artspecCollapsibleRfcTreeKeys,
  compareSemver as compareRfcVersionTuple,
  countRfcTreeEntries as countRfcTreeDescendantEntries,
  extractRfcHeaderFields,
  findRfcSearchMatchRanges,
  findUncategorizedRfcs as artspecFindUncategorizedRfcs,
  isMajorRfcVersion,
  isSemver as isValidRfcSemver,
  parseRfcDocument as artspecParseRfcDocument,
  readRfcTreeCollapsed as artspecReadRfcTreeCollapsed,
  relatedRfcPrs as artspecRelatedRfcPrs,
  rfcDocForLocale,
  rfcDocVersion,
  rfcEntryChanges as artspecRfcEntryChanges,
  rfcEntryMeta as artspecRfcEntryMeta,
  rfcEntryOf as artspecRfcEntryOf,
  rfcEntryShortTitle as artspecRfcEntryShortTitle,
  rfcEntryTitle,
  rfcPagerFor as artspecRfcPagerFor,
  rfcReadmeParts as artspecRfcReadmeParts,
  searchRfcRecords,
  shortRfcNumber,
  shortRfcTitle as artspecShortRfcTitle,
  stripRfcMarkdown,
  writeRfcTreeCollapsed as artspecWriteRfcTreeCollapsed,
  type ExternalDocument,
  type ParsedRfcDocument as ParsedDocument,
  type RfcCatalogTreeNode as RfcTreeNode,
  type RfcChangeRelease,
  type RfcChangesSection,
  type RfcDiffSource,
  type RfcDocument,
  type RfcEditionPr,
  type RfcEntry,
  type RfcHeaderField,
  type RfcHistoryMap,
  type RfcMeta,
  type RfcPagerItem,
  type RfcPrDocRef,
  type RfcPrRecord,
  type RfcRelatedPr,
  type RfcSearchHit,
  type RfcSearchRecord,
  type RfcStatus,
  type RfcTreeSpec,
} from "artspec/browser";
import { slugifyHeading } from "@prismshadow/penguin-ui/site";
import { REPO_URL } from "./links";

export {
  compareRfcVersionTuple,
  countRfcTreeDescendantEntries,
  extractRfcHeaderFields,
  findRfcSearchMatchRanges,
  isMajorRfcVersion,
  isValidRfcSemver,
  rfcDocForLocale,
  rfcDocVersion,
  rfcEntryTitle,
  searchRfcRecords,
  shortRfcNumber,
};
export type {
  ExternalDocument,
  ParsedDocument,
  RfcChangeRelease,
  RfcChangesSection,
  RfcDiffSource,
  RfcDocument,
  RfcEditionPr,
  RfcEntry,
  RfcHeaderField,
  RfcHistoryMap,
  RfcMeta,
  RfcPagerItem,
  RfcPrDocRef,
  RfcPrRecord,
  RfcRelatedPr,
  RfcSearchHit,
  RfcSearchRecord,
  RfcStatus,
  RfcTreeNode,
};

export const RFC_TREE_COLLAPSED_STORAGE_KEY = "penguin-rfc-tree-collapsed-v1";
const PRFC_PREFIX = "PRFC";

const documents = import.meta.glob("../../../../rfcs/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

export const rfcPrRecords = (rawPrRecords as RfcPrRecord[] | undefined) ?? [];

export function rfcPrOfUrl(url: string): RfcPrRecord | undefined {
  return rfcPrRecords.find((pr) => pr.url === url);
}

export function parseRfcDocument(file: string, raw: string): ParsedDocument | null {
  return artspecParseRfcDocument(file, raw, PRFC_PREFIX);
}

export function buildRfcIndex(
  docs: Record<string, string>,
  prRecords: readonly RfcPrRecord[] = [],
): RfcEntry[] {
  return artspecBuildRfcIndex(docs, prRecords, { prefix: PRFC_PREFIX });
}

export const rfcEntries = buildRfcIndex(documents, rfcPrRecords);

export function shortRfcTitle(title: string): string {
  return artspecShortRfcTitle(title, PRFC_PREFIX);
}

export function rfcEntryShortTitle(entry: RfcEntry, locale: string): string {
  return artspecRfcEntryShortTitle(entry, locale, PRFC_PREFIX);
}

export function relatedRfcPrs(
  entry: Pick<RfcEntry, "id" | "number">,
  records: readonly RfcPrRecord[] = rfcPrRecords,
): RfcRelatedPr[] {
  return artspecRelatedRfcPrs(entry.id, entry.number, records);
}

export function rfcEntryChanges(
  entry: RfcEntry,
  locale: string,
  records: readonly RfcPrRecord[] = rfcPrRecords,
): RfcChangesSection | undefined {
  return artspecRfcEntryChanges(entry, locale, records);
}

export function rfcEntryMeta(
  entry: RfcEntry,
  locale: string,
  records: readonly RfcPrRecord[] = rfcPrRecords,
): RfcMeta {
  return artspecRfcEntryMeta(entry, locale, records);
}

export function repositoryHref(file: string): string {
  return `${REPO_URL}/blob/main/rfcs/${file}`;
}

export function rfcBodyMarkdown(raw: string): string {
  return stripRfcMarkdown(raw);
}

export function rfcArticleBodyMarkdown(
  raw: string,
  stripHeaderFields = false,
  stripChanges = false,
): string {
  return stripRfcMarkdown(raw, { stripHeaderFields, stripChanges });
}

/**
 * Preferred top-level group order for the landing page tree.
 * Individual RFCs never edit this list — they declare `- Category:` (a group path or another
 * RFC's number like `PRFC-0003`) directly in their own Markdown header. Any new group path also
 * materializes dynamically via `allowDynamicGroups: true`.
 */
export const RFC_TREE_SPEC: readonly RfcTreeSpec[] = [
  { key: "meta", label: "Meta" },
  { key: "modules-and-plugins", label: "Modules & Plugins" },
  {
    key: "harness",
    label: "Harness",
    children: [
      { key: "observability", label: "Observability" },
      { key: "agent", label: "Agent" },
      { key: "runtime", label: "Runtime" },
      { key: "distribution", label: "Distribution" },
    ],
  },
];

/**
 * Fallback categories ONLY for historical pre-`Category` open RFC PRs until they add `- Category:`
 * in their own headers.
 */
const LEGACY_OPEN_RFC_CATEGORIES: Readonly<Record<string, string>> = {
  "PRFC-0004": "PRFC-0003",
  "PRFC-0008": "Harness / Observability",
  "PRFC-0010": "PRFC-0001",
  "PRFC-0011": "Harness / Runtime",
  "PRFC-0012": "PRFC-0003",
  "PRFC-0016": "Harness / Agent",
  "PRFC-0017": "Harness / Agent",
  "PRFC-0025": "PRFC-0001",
  "PRFC-0026": "Harness / Runtime",
  "PRFC-0027": "PRFC-0003",
  "PRFC-0028": "PRFC-0019",
  "PRFC-0029": "Harness / Runtime",
  "PRFC-0030": "Harness / Runtime",
  "PRFC-0031": "Harness / Runtime",
  "PRFC-0040": "Harness / Agent",
  "PRFC-0041": "Harness / Agent",
  "PRFC-0042": "Harness / Agent",
  "PRFC-0043": "Harness / Agent",
  "PRFC-0044": "Harness / Agent",
  "PRFC-0045": "Harness / Agent",
  "PRFC-0046": "Harness / Agent",
  "PRFC-0047": "Harness / Agent",
};

const RFC_SLUG_ALIASES: Readonly<Record<string, string>> = {
  "PRFC-0024-cli-resolution": "PRFC-0024-cli-modules",
};

export function findUncategorizedRfcs(entries: readonly RfcEntry[] = rfcEntries): RfcEntry[] {
  return artspecFindUncategorizedRfcs(entries, RFC_TREE_SPEC, LEGACY_OPEN_RFC_CATEGORIES, {
    allowDynamicGroups: true,
  });
}

export function buildRfcTree(
  entries: readonly RfcEntry[] = rfcEntries,
  options?: { disallowUncategorized?: boolean },
): RfcTreeNode[] {
  return buildRfcTreeFromSpec(entries, RFC_TREE_SPEC, {
    fallbackGroupKey: "uncategorized",
    fallbackGroupLabel: "Uncategorized",
    disallowUncategorized: options?.disallowUncategorized,
    fallbackCategories: LEGACY_OPEN_RFC_CATEGORIES,
    allowDynamicGroups: true,
  });
}

export const rfcTree = buildRfcTree(rfcEntries);

export function collapsibleRfcTreeKeys(nodes: readonly RfcTreeNode[] = rfcTree): string[] {
  return artspecCollapsibleRfcTreeKeys(nodes);
}

export function readRfcTreeCollapsed(
  validKeys: ReadonlySet<string> = new Set(collapsibleRfcTreeKeys()),
  storage?: Pick<Storage, "getItem"> | null,
): Set<string> {
  return artspecReadRfcTreeCollapsed(RFC_TREE_COLLAPSED_STORAGE_KEY, validKeys, storage);
}

export function writeRfcTreeCollapsed(
  collapsed: Iterable<string>,
  storage?: Pick<Storage, "setItem"> | null,
): void {
  artspecWriteRfcTreeCollapsed(RFC_TREE_COLLAPSED_STORAGE_KEY, collapsed, storage);
}

export function rfcEntryOf(id: string): RfcEntry | undefined {
  return artspecRfcEntryOf(rfcEntries, id, { prefix: PRFC_PREFIX, aliases: RFC_SLUG_ALIASES });
}

export function rfcReadmeParts(locale: string): { intro: string; tail: string } {
  return artspecRfcReadmeParts(documents, locale);
}

export function rfcPagerFor(
  activeId: string,
  locale: string,
  indexLabel: string,
): { prev?: RfcPagerItem; next?: RfcPagerItem } {
  return artspecRfcPagerFor(rfcEntries, activeId, locale, indexLabel);
}

export function buildRfcSearchRecords(
  locale: string,
  indexPage: { title: string; body: string },
): RfcSearchRecord[] {
  return artspecBuildRfcSearchRecords(rfcEntries, locale, indexPage, { slugifyHeading });
}

let cachedRfcHistory: RfcHistoryMap | null = null;
let pendingRfcHistory: Promise<RfcHistoryMap> | null = null;

/** Lazily load git SemVer snapshots from `virtual:penguin-rfc-history` (code-split chunk). */
export function loadRfcHistory(): Promise<RfcHistoryMap> {
  if (cachedRfcHistory) return Promise.resolve(cachedRfcHistory);
  if (!pendingRfcHistory) {
    pendingRfcHistory = import("virtual:penguin-rfc-history")
      .then((mod) => {
        cachedRfcHistory = (mod.history as RfcHistoryMap | undefined) ?? {};
        return cachedRfcHistory;
      })
      .catch(() => {
        cachedRfcHistory = {};
        return cachedRfcHistory;
      });
  }
  return pendingRfcHistory;
}

/** Build diff sources (active open/draft PRs + SemVer git snapshots) for a landed RFC entry. */
export function rfcEntryDiffSources(
  entry: RfcEntry,
  historyMap: RfcHistoryMap | null,
  records: readonly RfcPrRecord[] = rfcPrRecords,
): RfcDiffSource[] {
  const hist = historyMap?.[entry.id];
  return artspecBuildRfcDiffSources({
    id: entry.id,
    number: entry.number,
    currentEnRaw: entry.en?.raw,
    currentZhRaw: entry.zh?.raw,
    enSnapshots: hist?.en,
    zhSnapshots: hist?.zh,
    prRecords: records,
  });
}
