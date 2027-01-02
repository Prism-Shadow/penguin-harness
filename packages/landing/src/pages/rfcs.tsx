/**
 * Thin PenguinHarness route over `@artspec/ui-react`'s `<RfcIndexView>`.
 */
import { useMemo } from "react";
import { formatRfcTreeMarkdown } from "artspec/browser";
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
  rfcReadmeParts,
  rfcTree,
} from "../lib/rfcs";
import { S } from "../lib/strings";

/** The index page's body as Markdown: README intro, the RFC tree, and the README sections. */
export function rfcIndexMarkdown(locale: string): string {
  const { intro, tail } = rfcReadmeParts(locale);
  const lines = [
    ...(intro ? [intro, ""] : []),
    `## ${S.rfcs.sectionAll}`,
    "",
    ...formatRfcTreeMarkdown(rfcTree, locale, { prefix: "PRFC" }),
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
      defaultStatusFilter="merged"
      treeLabels={{
        heading: S.rfcs.sectionAll,
        expandAll: S.rfcs.expandAll,
        collapseAll: S.rfcs.collapseAll,
        expandNode: S.rfcs.expandNode,
        collapseNode: S.rfcs.collapseNode,
        filterMerged: S.rfcs.filterMerged,
        filterOpen: S.rfcs.filterOpen,
        filterAll: S.rfcs.filterAll,
        openRevisions: S.rfcs.openRevisions,
        draftBadge: S.rfcs.draftBadge,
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
