/**
 * The complete directory under the featured carousel, in card mode: a row of category tabs and a
 * search box, nothing more, over a grid of cover cards (cover, title, one line, at most two tags,
 * then the publisher and a quiet line of facts).
 */
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useLocation, useNavigationType } from "react-router";
import { CoverCard, ShowcaseGrid, useSiteLocale } from "@prismshadow/penguin-ui/site";
import { HubTag } from "../../components/hub/hub-icon";
import { HubList } from "../../components/hub/hub-list";
import type { HubTabs } from "../../components/hub/hub-list";
import { PluginCover, useEntryLink } from "../../components/hub/market";
import { recallScroll } from "../../lib/hub/back";
import { pick, plainText, titleOf } from "../../lib/hub/text";
import type { PluginSummary } from "../../lib/hub/types";
import { S } from "../../lib/strings";

const CATEGORY_ORDER = [
  "rsi",
  "office-productivity",
  "software-development",
  "ai-app-development",
  "learning-life",
  "utilities",
  "entertainment",
  "sandbox",
  "other",
];

const categoryLabel = (id: string) => S.hub.plugins.categories[id] ?? id;

/** Position in CATEGORY_ORDER; an unknown category sorts with "other". */
const rank = (category: string) => {
  const index = CATEGORY_ORDER.indexOf(category);
  return index === -1 ? CATEGORY_ORDER.length - 1 : index;
};

export function PluginDirectory({
  plugins,
  selected,
}: {
  plugins: PluginSummary[];
  selected: PluginSummary[];
}) {
  const curated = (plugin: PluginSummary) => {
    const index = selected.findIndex((item) => item.id === plugin.id);
    return index === -1 ? selected.length : index;
  };
  const { locale } = useSiteLocale();
  const t = S.hub.plugins;
  const byTitle = (a: PluginSummary, b: PluginSummary) =>
    titleOf(locale, a).localeCompare(titleOf(locale, b), locale);

  const tabs: HubTabs<PluginSummary> = {
    id: "category",
    label: t.facetCategory,
    allLabel: t.allCategories,
    value: (plugin) => (CATEGORY_ORDER.includes(plugin.category) ? plugin.category : "other"),
    valueLabel: categoryLabel,
    order: CATEGORY_ORDER,
  };

  return (
    <HubList
      title={t.title}
      className="pt-0"
      items={plugins}
      keyOf={(plugin) => plugin.id}
      texts={(plugin) => [
        plugin.id,
        plugin.title,
        plugin.titleZh,
        plugin.short,
        plugin.shortZh,
        plugin.author?.name,
      ]}
      facets={[]}
      tabs={tabs}
      sorts={[
        {
          id: "selected",
          label: t.sortSelected,
          compare: (a, b) =>
            curated(a) - curated(b) || rank(a.category) - rank(b.category) || byTitle(a, b),
        },
      ]}
      wrapList={(cards) => <PluginGrid cards={cards} />}
      renderItem={(plugin) => <PluginCard plugin={plugin} />}
    />
  );
}

/** One plugin in the grid: its cover, name and one line, at most two tags, and its facts. */
function PluginCard({ plugin }: { plugin: PluginSummary }) {
  const { locale } = useSiteLocale();
  const entryLink = useEntryLink();
  const t = S.hub.plugins;
  const facts = [
    plugin.author?.name,
    plugin.version,
    plugin.skillCount > 0 ? t.skillCount(plugin.skillCount) : undefined,
  ].filter((fact): fact is string => fact !== undefined);
  return (
    <CoverCard
      cover={<PluginCover plugin={plugin} />}
      title={titleOf(locale, plugin)}
      description={plainText(pick(locale, plugin.short, plugin.shortZh))}
      tags={[
        ...(plugin.selected ? [<HubTag key="selected">{t.selected}</HubTag>] : []),
        <HubTag key="category">{categoryLabel(plugin.category)}</HubTag>,
      ]}
      meta={facts.join(" · ")}
      {...entryLink(`/plugins/${plugin.id}`)}
    />
  );
}

const CARD_BATCH = 6;

/** Mount covers as readers approach them. Queries and facets always see every record. */
function PluginGrid({ cards }: { cards: ReactNode[] }) {
  const location = useLocation();
  const arrival = useNavigationType();
  const [limit, setLimit] = useState(() =>
    recallScroll(location.key) ? cards.length : CARD_BATCH,
  );
  const more = useRef<HTMLButtonElement>(null);
  const hasMore = limit < cards.length;
  useLayoutEffect(() => {
    const y = recallScroll(location.key);
    if (arrival === "POP" && y !== undefined) window.scrollTo(0, y);
  }, [location.key, arrival]);
  useEffect(() => {
    const target = more.current;
    if (!target || !hasMore || !("IntersectionObserver" in window)) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setLimit((limit) => limit + CARD_BATCH);
      },
      { rootMargin: "160px" },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [limit, hasMore]);
  return (
    <>
      <ShowcaseGrid layout="cards" className="site-ui">
        {cards.slice(0, limit)}
      </ShowcaseGrid>
      {hasMore && (
        <button
          ref={more}
          type="button"
          onClick={() => setLimit(limit + CARD_BATCH)}
          className="mt-4 rounded-md px-3 py-2 text-sm text-gray-700 hover:underline dark:text-gray-300"
        >
          {S.nav.more}
        </button>
      )}
    </>
  );
}
