/**
 * 封面陈列: the plugin market's shared modules (`components/showcase/`) under the theme being
 * previewed. The one cover every plugin wears, for a row of shipped plugins; the three kinds of
 * icon on its tile (a line icon, a picture icon, none); cover cards in their grid: short words, overlong words with
 * the machine they came from, the full foot, a foot without controls, the Web App market's card
 * (its version chip and its bar of text actions), and the placeholder, then four market cards as
 * the Web App lays them out — all switched between cards and the list by the layout toggle (in
 * the list, a market card is one row, two abreast where two fit); the selected carousel with three
 * slides, with its thumbnail rail and with its controls alone; and a product page's parts. The
 * public sites' rendering of the same modules is the 公开站点 board's.
 */
import type { ReactNode } from "react";
import {
  Badge,
  Button,
  Cover,
  CoverCard,
  CoverCardSkeleton,
  EntityCardAction,
  GlyphIcon,
  ICON_SIZE,
  ICONS,
  MetaLine,
  ProductColumns,
  ProductFacts,
  ProductGallery,
  ProductHero,
  ProductParts,
  ProductPrompt,
  ProductSection,
  pluginArtOf,
  useShowcaseLayout,
  ShowcaseCarousel,
  ShowcaseGrid,
  ShowcaseLayoutToggle,
  StatusMark,
  StepTrail,
  StoreList,
  StoreRow,
  StoreRowAction,
  StoreRowState,
} from "@prismshadow/penguin-ui";
import { BoardGroup } from "../../foundations/shared";
import { useGallery } from "../../state";
import {
  ICONS_BY_PLUGIN,
  LeadTile,
  PICTURE_ICON,
  SAMPLE_PLUGINS,
  deckPicture,
  plugIcon,
  sampleShots,
  sampleSlides,
} from "./showcase-samples";

const PACKAGE = "@penguinharness/penguin-support";

/** The market specimen: two plugins not installed anywhere, two installed on some Agents. */
const MARKET_CARDS = [
  {
    seed: "use-bento-slides",
    svg: ICONS_BY_PLUGIN.bento,
    title: "barTitle",
    description: "barDescription",
    version: "v0.3.1",
    agents: 0,
  },
  {
    seed: "goal",
    svg: ICONS_BY_PLUGIN.goal,
    title: "shortTitle",
    description: "shortDescription",
    version: "v0.2.18",
    agents: 2,
  },
  {
    seed: "penguin-support",
    svg: ICONS_BY_PLUGIN.support,
    title: "fullTitle",
    description: "fullDescription",
    version: "v0.2.18",
    agents: 1,
  },
  {
    seed: "data-analysis",
    svg: ICONS_BY_PLUGIN.data,
    title: "plainTitle",
    description: "plainDescription",
    version: "v0.2.18",
    agents: 0,
  },
] as const;

function Specimen({ caption, children }: { caption: string; children: ReactNode }) {
  return (
    <figure className="m-0 grid gap-1.5">
      {children}
      <figcaption className="lib-caption">{caption}</figcaption>
    </figure>
  );
}

export function ShowcaseBoard() {
  const { state, mode, S } = useGallery();
  const t = S.library.showcase;
  const [layout, setLayout] = useShowcaseLayout("penguin.gallery.showcaseLayout");
  const tag = (words: string) => (
    <Badge key={words} variant="soft">
      {words}
    </Badge>
  );
  const parts = t.parts.map((part, i) => ({
    key: part.name,
    mark: <GlyphIcon d={i === 0 ? ICONS.sparkles : ICONS.appWindow} size={ICON_SIZE.rowLead} />,
    name: part.name,
    kind: part.kind,
    description: part.description,
    ...(part.kind === "Workbench"
      ? {
          action: (
            <Button size="sm" variant="secondary">
              {t.openApp}
            </Button>
          ),
        }
      : {}),
  }));
  return (
    <div className="gf-board">
      <BoardGroup title={t.generated} aside={t.generatedHint}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          {SAMPLE_PLUGINS.map((plugin) => (
            <Specimen key={plugin.name} caption={plugin.name}>
              <Cover art={pluginArtOf(plugin.name)} icon={plugIcon(plugin.svg)} />
            </Specimen>
          ))}
        </div>
      </BoardGroup>

      <BoardGroup title={t.logoOnly} aside={t.logoOnlyHint}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Specimen caption={t.lineIcon}>
            <Cover icon={plugIcon(ICONS_BY_PLUGIN.goal)} />
          </Specimen>
          <Specimen caption={t.pictureIcon}>
            <Cover icon={PICTURE_ICON} />
          </Specimen>
          <Specimen caption={t.noIcon}>
            <Cover />
          </Specimen>
        </div>
      </BoardGroup>

      <BoardGroup title={t.screenshotCover} aside={t.screenshotCoverHint}>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <Specimen caption={t.screenshot}>
            <Cover icon={plugIcon(ICONS_BY_PLUGIN.bento)} shot={{ src: deckPicture(state.lang) }} />
          </Specimen>
          <Specimen caption={t.screenshotBroken}>
            <Cover
              icon={plugIcon(ICONS_BY_PLUGIN.bento)}
              shot={{ src: `${import.meta.env.BASE_URL}missing-shot.webp` }}
            />
          </Specimen>
        </div>
      </BoardGroup>

      <BoardGroup title={t.cards} aside={t.cardsHint}>
        <div className="mb-3 flex justify-end">
          <ShowcaseLayoutToggle
            value={layout}
            onChange={setLayout}
            labels={{ group: t.layoutLabel, cards: t.cardView, list: t.listView }}
          />
        </div>
        <ShowcaseGrid layout={layout}>
          <CoverCard
            cover={<Cover art={pluginArtOf("goal")} icon={plugIcon(ICONS_BY_PLUGIN.goal)} />}
            title={t.shortTitle}
            description={t.shortDescription}
          />
          <CoverCard
            cover={<Cover />}
            title={t.longTitle}
            titleHint="@penguinharness/agent-company"
            origin={t.origin}
            description={t.longDescription}
          />
          <CoverCard
            // A card that is a container of its own (its controls show their words when it is
            // wide): the grid's phone rule still reads the grid, which names its container.
            className="@container"
            cover={
              <Cover
                art={pluginArtOf("penguin-support")}
                icon={plugIcon(ICONS_BY_PLUGIN.support)}
              />
            }
            title={t.fullTitle}
            titleHint={PACKAGE}
            description={t.fullDescription}
            tags={[tag(t.tagSelected), tag(t.tagCategory), tag(t.tagBuiltin)]}
            meta={
              <MetaLine>
                <span className="shrink-0 font-mono">v0.2.18</span>
                <StatusMark
                  glyph={ICONS.checkCircle}
                  tone="success"
                  label={t.installed}
                  hint={t.installedHint}
                />
              </MetaLine>
            }
            actions={[
              <EntityCardAction key="quick" glyph={ICONS.paperPlane} label={t.quickStart} />,
              <EntityCardAction key="manage" glyph={ICONS.download} label={t.manage} />,
            ]}
          />
          <CoverCard
            cover={<Cover />}
            title={t.plainTitle}
            description={t.plainDescription}
            tags={[tag(t.tagBuiltin)]}
            meta={
              <MetaLine>
                <span className="shrink-0 font-mono">v0.2.18</span>
              </MetaLine>
            }
          />
          <CoverCard
            cover={<Cover icon={plugIcon(ICONS_BY_PLUGIN.bento)} />}
            title={t.barTitle}
            description={t.barDescription}
            version="v0.3.1"
            bar={[
              { key: "install", label: t.barInstall },
              { key: "quick", label: t.quickStart, hint: t.barQuickHint, disabled: true },
            ]}
          />
          <CoverCardSkeleton />
        </ShowcaseGrid>
        <div className="mt-6">
          <Specimen caption={t.marketCaption}>
            <ShowcaseGrid layout={layout} data-testid="market-grid">
              {MARKET_CARDS.map((card) => (
                <CoverCard
                  key={card.seed}
                  data-plugin={card.seed}
                  cover={
                    layout === "list" ? (
                      <LeadTile svg={card.svg} />
                    ) : (
                      <Cover icon={plugIcon(card.svg)} />
                    )
                  }
                  title={t[card.title]}
                  description={t[card.description]}
                  version={card.version}
                  bar={[{ key: "main", label: card.agents > 0 ? t.storeOpen : t.barInstall }]}
                />
              ))}
            </ShowcaseGrid>
          </Specimen>
        </div>
      </BoardGroup>

      <BoardGroup title={t.storeList} aside={t.storeListHint}>
        <div className="grid gap-6">
          <StoreList label={t.storeList} data-testid="store-list">
            {MARKET_CARDS.map((card, i) => (
              <StoreRow
                key={card.seed}
                data-plugin={card.seed}
                icon={
                  <span className="grid size-11 shrink-0 place-items-center rounded-[var(--ui-radius-md)] border border-line text-fg-muted">
                    <GlyphIcon d={ICONS.puzzle} size={ICON_SIZE.rowLead} />
                  </span>
                }
                title={t[card.title]}
                description={t[card.description]}
                {...(card.agents > 0 ? { meta: t.storeMeta(card.agents) } : {})}
                action={
                  i === 3 ? (
                    <StoreRowState>{t.storeInstalled}</StoreRowState>
                  ) : (
                    <StoreRowAction>{card.agents > 0 ? t.storeOpen : t.barInstall}</StoreRowAction>
                  )
                }
                onOpen={() => undefined}
              />
            ))}
          </StoreList>
          <Specimen caption={t.stepTrailCaption}>
            <StepTrail steps={t.steps} current={1} label={t.stepTrailCaption} />
          </Specimen>
        </div>
      </BoardGroup>

      <BoardGroup title={t.carousel} aside={t.carouselHint}>
        <ShowcaseCarousel
          slides={sampleSlides(t, () => (
            <>
              <Button variant="primary">{t.viewDetails}</Button>
              <Button variant="secondary">{t.quickStart}</Button>
            </>
          ))}
          label={t.carouselLabel}
          eyebrow={t.eyebrow}
          labels={t.carouselLabels}
        />
        <div className="mt-6">
          <Specimen caption={t.carouselControlsCaption}>
            <ShowcaseCarousel
              navigation="controls"
              slides={sampleSlides(t, () => (
                <Button variant="primary">{t.viewDetails}</Button>
              ))}
              label={t.carouselLabel}
              eyebrow={t.eyebrow}
              labels={t.carouselLabels}
            />
          </Specimen>
        </div>
      </BoardGroup>

      <BoardGroup title={t.product} aside={t.productHint}>
        <ProductHero
          level={2}
          cover={<Cover icon={plugIcon(ICONS_BY_PLUGIN.support)} />}
          lead={<LeadTile svg={ICONS_BY_PLUGIN.support} />}
          eyebrow={t.eyebrow}
          title={t.fullTitle}
          subtitleCode={PACKAGE}
          tagline={t.fullDescription}
          tags={[tag(t.tagSelected), tag(t.tagCategory), tag(t.tagBuiltin)]}
          actions={
            <>
              <Button variant="primary">{t.openApp}</Button>
              <Button variant="secondary">{t.quickStart}</Button>
            </>
          }
          facts={
            <MetaLine>
              <span className="shrink-0 font-mono">v0.2.18</span>
              <span>PenguinHarness</span>
              <span>Apache-2.0</span>
            </MetaLine>
          }
        />
        <ProductSection title={t.screenshots} level={3}>
          <ProductGallery
            shots={sampleShots(t, state.lang, mode === "dark")}
            label={t.screenshots}
          />
        </ProductSection>
        <ProductColumns
          aside={
            <ProductFacts
              facts={[
                { label: t.facts.version, value: "0.2.18" },
                { label: t.facts.category, value: t.tagCategory },
                { label: t.facts.author, value: "PenguinHarness" },
                { label: t.facts.license, value: "Apache-2.0" },
                {
                  label: t.facts.package,
                  // A package name breaks after its scope, not inside a word.
                  value: (
                    <span className="font-mono">
                      @penguinharness/
                      <wbr />
                      penguin-support
                    </span>
                  ),
                },
              ]}
            />
          }
        >
          <ProductSection title={t.about} level={3}>
            <p className="m-0 text-sm leading-relaxed">{t.aboutBody}</p>
          </ProductSection>
          <ProductSection title={t.installs} level={3}>
            <ProductParts parts={parts} />
          </ProductSection>
          <ProductSection title={t.quickStart} level={3}>
            <ProductPrompt
              prompt={t.prompt}
              note={t.promptNote}
              action={
                <Button size="sm" variant="primary">
                  {t.send}
                </Button>
              }
            />
          </ProductSection>
        </ProductColumns>
      </BoardGroup>
    </div>
  );
}
