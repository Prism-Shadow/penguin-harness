/**
 * Thin PenguinHarness route over `@artspec/ui-react`'s `<RfcIndexView>`.
 */
import { useMemo } from "react";
import { RfcIndexView } from "@artspec/ui-react";
import {
  extractToc,
  highlightSiteCode,
  SITE_DOC_REMARK_PLUGINS,
  SiteCopyButton,
  SiteMarkdown,
  slugifyHeading,
  useActiveTocEntry,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import {
  RFC_MD_COMPONENTS,
  toArtspecTree,
  usePenguinRfcShellProps,
} from "../components/rfc-sidebar";
import { useDocumentMeta } from "../lib/document-meta";
import {
  repositoryHref,
  RFC_TREE_COLLAPSED_STORAGE_KEY,
  rfcDocForLocale,
  rfcEntryShortTitle,
  rfcReadmeParts,
  rfcTree,
} from "../lib/rfcs";
import type { RfcTreeNode } from "../lib/rfcs";
import { S } from "../lib/strings";

function formatTreeMarkdown(nodes: readonly RfcTreeNode[], locale: string, depth = 0): string[] {
  const indent = "  ".repeat(depth);
  const lines: string[] = [];
  for (const node of nodes) {
    if (node.editionPr) {
      const pr = node.editionPr;
      const safeTitle = pr.title.replace(/([[\]])/g, "\\$1");
      lines.push(`${indent}- [#${pr.number} ${safeTitle}](${pr.url})`);
    } else if (!node.entry) {
      lines.push(`${indent}- **${node.label}**`);
    } else {
      const entry = node.entry;
      const doc = rfcDocForLocale(entry, locale);
      const shortTitle = rfcEntryShortTitle(entry, locale);
      const rfcLink =
        entry.status === "merged" && doc
          ? `[${entry.number}](/rfcs/${entry.id})`
          : entry.prHref
            ? `[${entry.number}](${entry.prHref})`
            : entry.number;
      const prBadge =
        entry.prNumber && entry.prHref ? ` ([#${entry.prNumber}](${entry.prHref}))` : "";
      lines.push(`${indent}- ${rfcLink} ${shortTitle}${prBadge}`);
    }
    if (node.children?.length) {
      lines.push(...formatTreeMarkdown(node.children, locale, depth + 1));
    }
  }
  return lines;
}

/** The index page's body as Markdown: README intro, the RFC tree, and the README sections. */
export function rfcIndexMarkdown(locale: string): string {
  const { intro, tail } = rfcReadmeParts(locale);
  const lines = [
    ...(intro ? [intro, ""] : []),
    `## ${S.rfcs.sectionAll}`,
    "",
    ...formatTreeMarkdown(rfcTree, locale),
    "",
    ...S.rfcs.notes.map((note) => `- ${note}`),
    ...(tail ? ["", tail] : []),
    "",
  ];
  return lines.join("\n");
}

export function RfcsPage() {
  const { locale } = useSiteLocale();
  useDocumentMeta(`${S.rfcs.title} | ${S.siteName}`, S.rfcs.description);
  const { intro, tail } = useMemo(() => rfcReadmeParts(locale), [locale]);
  const body = useMemo(() => rfcIndexMarkdown(locale), [locale]);
  const postTreeMarkdown = useMemo(
    () => [...S.rfcs.notes.map((note) => `- ${note}`), ...(tail ? ["", tail] : [])].join("\n"),
    [tail],
  );
  const copyText = `# ${S.rfcs.title}\n\n${S.rfcs.description}\n\n${body}`;
  const toc = useMemo(() => extractToc(body), [body]);
  const { activeId, pinTo } = useActiveTocEntry(toc);
  const readmeFile = locale === "zh" ? "README.zh.md" : "README.md";
  const allSectionId = slugifyHeading(S.rfcs.sectionAll);
  const artspecTree = useMemo(() => toArtspecTree(rfcTree, locale), [locale]);
  const shellProps = usePenguinRfcShellProps({
    activeId: "index",
    mobileLabel: S.rfcs.indexLabel,
    editHref: repositoryHref(readmeFile),
    indexSearchBody: body,
    toc,
    activeTocId: activeId,
    onPinToc: pinTo,
  });

  return (
    <RfcIndexView
      {...shellProps}
      title={S.rfcs.title}
      description={S.rfcs.description}
      tree={artspecTree}
      locale={locale === "zh" ? "zh" : "en"}
      treeHeading={S.rfcs.sectionAll}
      treeHeadingId={allSectionId}
      treeStorageKey={RFC_TREE_COLLAPSED_STORAGE_KEY}
      treeLabels={{
        heading: S.rfcs.sectionAll,
        expandAll: S.rfcs.expandAll,
        collapseAll: S.rfcs.collapseAll,
        expandNode: S.rfcs.expandNode,
        collapseNode: S.rfcs.collapseNode,
      }}
      headerAction={
        <SiteCopyButton
          text={copyText}
          label={S.rfcs.copyMarkdown}
          announcement={S.rfcs.copied}
          look="pill-md"
        />
      }
      intro={
        intro ? (
          <SiteMarkdown
            variant="doc"
            remarkPlugins={SITE_DOC_REMARK_PLUGINS}
            components={RFC_MD_COMPONENTS}
            highlight={highlightSiteCode}
          >
            {intro}
          </SiteMarkdown>
        ) : undefined
      }
      tail={
        <SiteMarkdown
          variant="doc"
          remarkPlugins={SITE_DOC_REMARK_PLUGINS}
          components={RFC_MD_COMPONENTS}
          highlight={highlightSiteCode}
        >
          {postTreeMarkdown}
        </SiteMarkdown>
      }
    />
  );
}
