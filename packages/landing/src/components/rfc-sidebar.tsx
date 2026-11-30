/**
 * Thin PenguinHarness adapter over `@artspec/ui-react` (`RfcShell`, `RfcIndex`, `RfcMeta`,
 * `RfcChanges`, `RfcDocView`, `RfcIndexView`, `RfcPrStatusIcon`), wiring React Router `<Link>`,
 * Penguin's `SiteSearchDialog` / `SiteToc`, and `PRFC-NNNN-*.md` link rewriting.
 */
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router";
import {
  RfcChanges,
  RfcDocView,
  RfcIndex,
  RfcIndexView,
  RfcMeta,
  RfcPrStatusIcon,
  RfcShell as ArtspecRfcShell,
  type RfcLinkRenderer,
  type RfcSidebarItem,
} from "@artspec/ui-react";
import type { RfcTreeNode as ArtspecTreeNode } from "artspec/browser";
import {
  currentSearchShortcutLabel,
  SearchIcon,
  SiteSearchButton,
  SiteSearchDialog,
  SiteToc,
  useSearchHotkey,
  useSiteLocale,
} from "@prismshadow/penguin-ui/site";
import type {
  SiteMarkdownComponents,
  SiteSearchResult,
  TocEntry,
} from "@prismshadow/penguin-ui/site";
import {
  buildRfcSearchRecords,
  findRfcSearchMatchRanges,
  RFC_TREE_COLLAPSED_STORAGE_KEY,
  rfcDocForLocale,
  rfcEntries,
  rfcEntryOf,
  rfcEntryShortTitle,
  rfcPagerFor,
  rfcPrOfUrl,
  rfcTree,
  searchRfcRecords,
} from "../lib/rfcs";
import type { RfcTreeNode } from "../lib/rfcs";
import { S } from "../lib/strings";

export { RfcChanges, RfcDocView, RfcIndex, RfcIndexView, RfcMeta, RfcPrStatusIcon };

export const renderRouterLink: RfcLinkRenderer = ({
  href,
  className,
  "aria-current": ariaCurrent,
  onClick,
  children,
}) => (
  <Link to={href} className={className} aria-current={ariaCurrent} onClick={onClick}>
    {children}
  </Link>
);

/** Convert Penguin's locale-aware RFC tree into `@artspec/ui-react`'s `RfcTreeNode[]`. */
export function toArtspecTree(nodes: readonly RfcTreeNode[], locale: string): ArtspecTreeNode[] {
  return nodes.map((node) => {
    const entry = node.entry;
    const doc = entry ? rfcDocForLocale(entry, locale) : undefined;
    const isMergedDoc = Boolean(entry && entry.status === "merged" && doc);
    return {
      key: node.key,
      ...(node.label ? { label: node.label } : {}),
      ...(node.editionPr ? { editionPr: node.editionPr } : {}),
      ...(entry
        ? {
            entry: {
              id: entry.id,
              number: entry.number,
              title: rfcEntryShortTitle(entry, locale),
              href: isMergedDoc ? `/rfcs/${entry.id}` : (entry.prHref ?? ""),
              external: !isMergedDoc,
              status: entry.status,
              ...(entry.prNumber !== undefined ? { prNumber: entry.prNumber } : {}),
              ...(entry.prHref ? { prHref: entry.prHref } : {}),
              prs: [],
              openEditions: entry.openEditions ?? [],
            },
          }
        : {}),
      ...(node.children?.length ? { children: toArtspecTree(node.children, locale) } : {}),
    };
  });
}

/** Sidebar items for all merged RFCs in the active locale. */
export function useRfcSidebarItems(): RfcSidebarItem[] {
  const { locale } = useSiteLocale();
  return useMemo(
    () =>
      rfcEntries
        .filter((entry) => entry.status === "merged" && rfcDocForLocale(entry, locale))
        .map((entry) => ({
          id: entry.id,
          number: entry.number,
          shortTitle: rfcEntryShortTitle(entry, locale),
          href: `/rfcs/${entry.id}`,
        })),
    [locale],
  );
}

/** Shared shell props (sidebar, pager, search dialog, TOC, hash scroll) for `RfcDocView` & `RfcIndexView`. */
export function usePenguinRfcShellProps({
  activeId,
  mobileLabel,
  editHref,
  indexSearchBody,
  toc,
  activeTocId,
  onPinToc,
}: {
  activeId: string;
  mobileLabel: string;
  editHref: string;
  indexSearchBody: string;
  toc: readonly TocEntry[];
  activeTocId: string;
  onPinToc: (id: string) => void;
}) {
  const { locale } = useSiteLocale();
  const { pathname, hash, key } = useLocation();
  const navigate = useNavigate();
  const [searchOpen, setSearchOpen] = useState(false);
  const searchReturnFocusRef = useRef<HTMLButtonElement | null>(null);
  const items = useRfcSidebarItems();
  const { prev, next } = useMemo(
    () => rfcPagerFor(activeId, locale, S.rfcs.indexLabel),
    [activeId, locale],
  );

  const openSearch = useCallback((trigger: HTMLButtonElement | null) => {
    searchReturnFocusRef.current = trigger;
    setSearchOpen(true);
  }, []);

  useSearchHotkey(
    searchOpen,
    useCallback(() => openSearch(null), [openSearch]),
  );

  useEffect(() => {
    if (!hash) return;
    let targetId = hash.slice(1);
    if (!targetId) return;
    try {
      targetId = decodeURIComponent(targetId);
    } catch {
      // Keep raw fragment if malformed.
    }
    const scrollToTarget = (): boolean => {
      const el = document.getElementById(targetId);
      if (!el) return false;
      el.scrollIntoView();
      onPinToc(targetId);
      return true;
    };
    if (!scrollToTarget()) {
      const frame = requestAnimationFrame(() => {
        scrollToTarget();
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [pathname, hash, key, onPinToc]);

  const records = useMemo(
    () => buildRfcSearchRecords(locale, { title: S.rfcs.indexLabel, body: indexSearchBody }),
    [locale, indexSearchBody],
  );

  type RfcDialogResult = SiteSearchResult & { target: string };
  const search = useCallback(
    (query: string): RfcDialogResult[] =>
      searchRfcRecords(records, query).map(({ record, snippet }, idx) => ({
        key: `${record.href}:${record.anchor || "page"}:${idx}`,
        title: record.heading || record.pageTitle,
        context: record.heading ? record.pageTitle : undefined,
        snippet: snippet || undefined,
        target: record.anchor ? `${record.href}#${record.anchor}` : record.href,
      })),
    [records],
  );

  return {
    items,
    activeId,
    indexHref: "/rfcs",
    sidebarTitle: S.rfcs.sidebarTitle,
    indexLabel: S.rfcs.indexLabel,
    mobileLabel,
    prev: prev ? { label: prev.title, href: prev.href } : undefined,
    next: next ? { label: next.title, href: next.href } : undefined,
    prevLabel: S.rfcs.prev,
    nextLabel: S.rfcs.next,
    editHref,
    editLabel: S.rfcs.editOnGithub,
    renderLink: renderRouterLink,
    searchSlot: (
      <SiteSearchButton
        label={S.rfcs.search.open}
        shortcut={currentSearchShortcutLabel()}
        onOpen={openSearch}
      />
    ),
    mobileSearchSlot: (
      <button
        type="button"
        onClick={(event) => openSearch(event.currentTarget)}
        aria-label={S.rfcs.search.open}
        className="site-search-trigger inline-flex h-9 w-9 shrink-0 items-center justify-center"
      >
        <SearchIcon className="h-4 w-4" />
      </button>
    ),
    tocSlot:
      toc.length >= 2 ? (
        <SiteToc label={S.rfcs.toc} entries={toc} activeId={activeTocId} onNavigate={onPinToc} />
      ) : undefined,
    dialogSlot: (
      <SiteSearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        returnFocusRef={searchReturnFocusRef}
        search={search}
        highlight={findRfcSearchMatchRanges}
        onSelect={(result) => navigate(result.target)}
        labels={S.rfcs.search}
      />
    ),
  };
}

export function RfcTreeView({ locale, headingId }: { locale: string; headingId?: string }) {
  const tree = useMemo(() => toArtspecTree(rfcTree, locale), [locale]);
  return (
    <RfcIndex
      tree={tree}
      locale={locale === "zh" ? "zh" : "en"}
      heading={S.rfcs.sectionAll}
      headingId={headingId}
      storageKey={RFC_TREE_COLLAPSED_STORAGE_KEY}
      renderLink={renderRouterLink}
      labels={{
        heading: S.rfcs.sectionAll,
        expandAll: S.rfcs.expandAll,
        collapseAll: S.rfcs.collapseAll,
        expandNode: S.rfcs.expandNode,
        collapseNode: S.rfcs.collapseNode,
      }}
    />
  );
}

/** Markdown link adapter for both the RFC index and individual RFC pages. */
export function RfcMdLink({ href = "", children }: { href?: string; children?: ReactNode }) {
  if (href.startsWith("#")) return <a href={href}>{children}</a>;
  if (href.startsWith("/")) return <Link to={href}>{children}</Link>;
  if (/^(?:\.\/|\.\.\/)?README(?:\.zh)?\.md(#.*)?$/i.test(href)) {
    const hash = href.includes("#") ? href.slice(href.indexOf("#")) : "";
    return <Link to={`/rfcs${hash}`}>{children}</Link>;
  }
  const rfcMatch = /^(?:\.\/)?(PRFC-\d+-[A-Za-z0-9_-]+)(?:\.zh)?\.md(#.*)?$/.exec(href);
  if (rfcMatch) {
    const targetId = rfcMatch[1]!;
    const hash = rfcMatch[2] ?? "";
    const entry = rfcEntryOf(targetId);
    if (entry && entry.status !== "merged") {
      const externalHref = entry.prHref ?? entry.en?.href;
      if (externalHref) {
        return (
          <a href={externalHref} target="_blank" rel="noreferrer">
            {children}
          </a>
        );
      }
    }
    return <Link to={`/rfcs/${entry?.id ?? targetId}${hash}`}>{children}</Link>;
  }
  if (/^https?:\/\//.test(href)) {
    const pr = rfcPrOfUrl(href);
    const text = typeof children === "string" ? children : "";
    if (pr && (text === `#${pr.number}` || text.startsWith(`#${pr.number} `))) {
      return (
        <span className="inline-flex items-baseline gap-1">
          <RfcPrStatusIcon status={pr.status} />
          <a href={href} target="_blank" rel="noreferrer" className="min-w-0">
            {children}
          </a>
        </span>
      );
    }
    return (
      <a href={href} target="_blank" rel="noreferrer">
        {children}
      </a>
    );
  }
  return <a href={href}>{children}</a>;
}

/** Module-level, so react-markdown keeps one element type across renders. */
export const RFC_MD_COMPONENTS: SiteMarkdownComponents = {
  a: ({ href, children }) => <RfcMdLink href={href}>{children}</RfcMdLink>,
};

export { ArtspecRfcShell };
