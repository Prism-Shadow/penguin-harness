/**
 * PenguinHarness RFC catalog bindings over `artspec/browser`:
 * wires `rfcs/*.md`, `virtual:penguin-rfc-prs`, Penguin's taxonomy (`RFC_TREE_SPEC`),
 * and historical slug aliases (`RFC_SLUG_ALIASES`).
 */
import { prs as rawPrRecords } from "virtual:penguin-rfc-prs";
import {
  buildRfcIndex as artspecBuildRfcIndex,
  buildRfcSearchRecords as artspecBuildRfcSearchRecords,
  buildRfcTreeFromSpec,
  collapsibleRfcTreeKeys as artspecCollapsibleRfcTreeKeys,
  compareSemver as compareRfcVersionTuple,
  countRfcTreeEntries as countRfcTreeDescendantEntries,
  extractRfcHeaderFields,
  findRfcSearchMatchRanges,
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
  type RfcDocument,
  type RfcEditionPr,
  type RfcEntry,
  type RfcHeaderField,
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
  RfcDocument,
  RfcEditionPr,
  RfcEntry,
  RfcHeaderField,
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

const RFC_TREE_SPEC: readonly RfcTreeSpec[] = [
  {
    key: "meta",
    label: "Meta",
    children: [{ key: "PRFC-0022-rfc-invariant", rfcId: "PRFC-0022-rfc-invariant" }],
  },
  {
    key: "modules-and-plugins",
    label: "Modules & Plugins",
    children: [
      {
        key: "PRFC-0001-module",
        rfcId: "PRFC-0001-module",
        children: [
          { key: "PRFC-0010-ui-modules", rfcId: "PRFC-0010-ui-modules" },
          { key: "PRFC-0024-cli-modules", rfcId: "PRFC-0024-cli-modules" },
          { key: "PRFC-0025-module-pass", rfcId: "PRFC-0025-module-pass" },
        ],
      },
      {
        key: "PRFC-0003-plugin",
        rfcId: "PRFC-0003-plugin",
        children: [
          { key: "PRFC-0004-plugin-scope", rfcId: "PRFC-0004-plugin-scope" },
          { key: "PRFC-0005-plugin-versioning", rfcId: "PRFC-0005-plugin-versioning" },
          { key: "PRFC-0006-plugin-distribution", rfcId: "PRFC-0006-plugin-distribution" },
          { key: "PRFC-0012-chat-bots", rfcId: "PRFC-0012-chat-bots" },
        ],
      },
    ],
  },
  {
    key: "harness",
    label: "Harness",
    children: [
      {
        key: "observability",
        label: "Observability",
        children: [{ key: "PRFC-0008-telemetry", rfcId: "PRFC-0008-telemetry" }],
      },
      {
        key: "agent",
        label: "Agent",
        children: [
          { key: "PRFC-0009-sandbox", rfcId: "PRFC-0009-sandbox" },
          { key: "PRFC-0015-agent-state", rfcId: "PRFC-0015-agent-state" },
          {
            key: "PRFC-0014-workflow",
            rfcId: "PRFC-0014-workflow",
            children: [{ key: "PRFC-0020-agent-workbench", rfcId: "PRFC-0020-agent-workbench" }],
          },
          { key: "PRFC-0017-session-surface", rfcId: "PRFC-0017-session-surface" },
          { key: "PRFC-0018-amsp", rfcId: "PRFC-0018-amsp" },
          { key: "PRFC-0019-rsi-toolkits", rfcId: "PRFC-0019-rsi-toolkits" },
          { key: "PRFC-0016-company-proposals", rfcId: "PRFC-0016-company-proposals" },
        ],
      },
      {
        key: "runtime",
        label: "Runtime",
        children: [
          { key: "PRFC-0002-hmr", rfcId: "PRFC-0002-hmr" },
          { key: "PRFC-0007-schema-migrations", rfcId: "PRFC-0007-schema-migrations" },
          { key: "PRFC-0011-single-socket", rfcId: "PRFC-0011-single-socket" },
          { key: "PRFC-0026-authorization", rfcId: "PRFC-0026-authorization" },
        ],
      },
      {
        key: "distribution",
        label: "Distribution",
        children: [
          {
            key: "PRFC-0021-distros",
            rfcId: "PRFC-0021-distros",
            children: [{ key: "PRFC-0023-harness-meta", rfcId: "PRFC-0023-harness-meta" }],
          },
        ],
      },
    ],
  },
];

const RFC_SLUG_ALIASES: Readonly<Record<string, string>> = {
  "PRFC-0024-cli-resolution": "PRFC-0024-cli-modules",
};

export function buildRfcTree(entries: readonly RfcEntry[] = rfcEntries): RfcTreeNode[] {
  return buildRfcTreeFromSpec(entries, RFC_TREE_SPEC, {
    fallbackGroupKey: "harness",
    fallbackGroupLabel: "Harness",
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
