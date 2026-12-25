/**
 * Thin PenguinHarness route over `@artspec/ui-react`'s `<RfcDocView>`.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { RfcDocView } from "@artspec/ui-react";
import {
  extractToc,
  highlightSiteCode,
  SITE_DOC_REMARK_PLUGINS,
  SiteCopyButton,
  SiteMarkdown,
  useActiveTocEntry,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import { RFC_MD_COMPONENTS, usePenguinRfcShellProps } from "../components/rfc-sidebar";
import { useDocumentMeta } from "../lib/document-meta";
import {
  loadRfcHistory,
  repositoryHref,
  rfcArticleBodyMarkdown,
  rfcBodyMarkdown,
  rfcDocForLocale,
  rfcEntryChanges,
  rfcEntryDiffSources,
  rfcEntryMeta,
  rfcEntryOf,
  rfcEntryShortTitle,
  rfcEntryTitle,
  shortRfcNumber,
  type RfcHistoryMap,
} from "../lib/rfcs";
import { S } from "../lib/strings";
import { rfcIndexMarkdown } from "./rfcs";

export function RfcDocPage() {
  const { id = "" } = useParams();
  const { locale } = useSiteLocale();
  const [historyMap, setHistoryMap] = useState<RfcHistoryMap | null>(null);

  useEffect(() => {
    let active = true;
    void loadRfcHistory().then((map) => {
      if (active) setHistoryMap(map);
    });
    return () => {
      active = false;
    };
  }, []);

  const entry = rfcEntryOf(id);
  const doc = entry ? rfcDocForLocale(entry, locale) : undefined;
  const title = entry ? rfcEntryTitle(entry, locale) : S.rfcs.title;
  useDocumentMeta(`${title} | ${S.siteName}`, S.rfcs.description);

  const meta = entry ? rfcEntryMeta(entry, locale) : undefined;
  const changes = entry ? rfcEntryChanges(entry, locale) : undefined;
  const diffSources = useMemo(
    () => (entry ? rfcEntryDiffSources(entry, historyMap) : []),
    [entry, historyMap],
  );
  const bilingual = useMemo(
    () =>
      entry?.en && entry?.zh
        ? {
            enRaw: entry.en.raw,
            zhRaw: entry.zh.raw,
            titleEn: entry.title,
            titleZh: entry.titleZh,
          }
        : undefined,
    [entry],
  );
  const tocSource = useMemo(() => (doc ? rfcBodyMarkdown(doc.raw) : ""), [doc]);
  const body = useMemo(
    () =>
      doc
        ? rfcArticleBodyMarkdown(
            doc.raw,
            Boolean(meta?.fields?.length),
            Boolean(changes?.releases.length),
          )
        : "",
    [doc, meta?.fields?.length, changes?.releases.length],
  );
  const indexBody = useMemo(() => rfcIndexMarkdown(locale), [locale]);
  const toc = useMemo(() => extractToc(tocSource), [tocSource]);
  const { activeId, pinTo } = useActiveTocEntry(toc);
  const shortTitle = entry ? rfcEntryShortTitle(entry, locale) : "";
  const shellProps = usePenguinRfcShellProps({
    activeId: entry?.id ?? "",
    mobileLabel: entry ? `${shortRfcNumber(entry.number)} ${shortTitle}` : S.rfcs.title,
    editHref: doc ? repositoryHref(doc.file) : repositoryHref("README.md"),
    indexSearchBody: indexBody,
    toc,
    activeTocId: activeId,
    onPinToc: pinTo,
  });

  if (!entry || !doc || !meta) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-24 text-center sm:px-6">
        <p className="text-lg font-medium">{S.rfcs.notFound}</p>
        <Link
          to="/rfcs"
          className="mt-4 inline-block text-sm text-brand-700 hover:underline dark:text-brand-300"
        >
          {S.rfcs.backToIndex}
        </Link>
      </div>
    );
  }

  return (
    <RfcDocView
      {...shellProps}
      title={title}
      meta={meta}
      locale={locale === "zh" ? "zh" : "en"}
      metaLabels={{
        version: S.rfcs.metaVersion,
        updated: S.rfcs.metaUpdated,
        latestPr: S.rfcs.metaPrs,
        noPrs: S.rfcs.metaNoPrs,
      }}
      headerAction={
        <SiteCopyButton
          text={doc.raw}
          label={S.rfcs.copyMarkdown}
          announcement={S.rfcs.copied}
          look="pill-md"
        />
      }
      body={
        <SiteMarkdown
          variant="doc"
          remarkPlugins={SITE_DOC_REMARK_PLUGINS}
          components={RFC_MD_COMPONENTS}
          highlight={highlightSiteCode}
        >
          {body}
        </SiteMarkdown>
      }
      changes={changes}
      diffSources={diffSources}
      bilingual={bilingual}
    />
  );
}
