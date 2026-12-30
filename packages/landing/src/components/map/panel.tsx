/**
 * The drawer's contents: the chosen place in plain words, and what only a developer needs folded at
 * its end. Its own texts load with its region (`loadRegion`); its name, its sentence and its thread
 * are already here.
 */
import { lazy, Suspense, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { AppTileIcon, Fold } from "@prismshadow/penguin-ui/site";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { REGION_IDS } from "../../../../docs/map/src/types";
import type {
  CodePlace,
  Fact,
  Footprint,
  MapLink,
  MapNode,
  NodeSummary,
  RegionId,
  Text,
} from "../../../../docs/map/src/types";
import { siteHref } from "../../lib/map/address";
import { loadRegion } from "../../lib/map/data";
import type { NodeIndex } from "../../lib/map/data";
import { S } from "../../lib/strings";
import { artOf } from "./map-art";
import { MapIcon, iconOf } from "./map-icon";
import { PlaceLink } from "./place-link";
import { BrokenPath, SourceLink, sourceUrl } from "./source-link";

/** The text as it is written, for when the chunk that formats it does not arrive. */
function PlainText({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/);
  return (
    <>
      {paragraphs.map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
    </>
  );
}

// A failed chunk throws out of `lazy`, and would take the whole map with it.
const MapMarkdown = lazy(() => import("./map-markdown").catch(() => ({ default: PlainText })));

const regionOf = (id: string) => id.split("/", 1)[0] as RegionId;

/** The full records of the regions a panel reads from, by id, as they arrive. */
function useDetails(regions: readonly RegionId[]): ReadonlyMap<string, MapNode> {
  const [details, setDetails] = useState<ReadonlyMap<string, MapNode>>(new Map());
  const wanted = regions.join(" ");
  useEffect(() => {
    let left = false;
    void Promise.all((wanted.split(" ").filter(Boolean) as RegionId[]).map(loadRegion)).then(
      (loaded) => {
        if (!left) setDetails(new Map(loaded.flat().map((node) => [node.id, node])));
      },
      // A chunk that fails to load reloads the page (main.tsx): nothing to handle here.
      () => undefined,
    );
    return () => {
      left = true;
    };
  }, [wanted]);
  return details;
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="map-block">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** A list that shows its first entries and folds the rest. */
function LongList<T>({
  items,
  first,
  render,
  className,
}: {
  items: readonly T[];
  first: number;
  render: (item: T, index: number) => ReactNode;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const rest = items.slice(first);
  // One or two more are shown, not folded behind a control as tall as they are.
  if (rest.length <= 2) return <ul className={className}>{items.map(render)}</ul>;
  return (
    <>
      <ul className={className}>{items.slice(0, first).map(render)}</ul>
      <Fold open={open}>
        <ul className={className}>{rest.map(render)}</ul>
      </Fold>
      <button
        type="button"
        className="map-more"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {open ? S.map.panel.less : S.map.panel.more(rest.length)}
      </button>
    </>
  );
}

/** The place's own text: its first paragraph, and the rest behind "Read more" unless `whole`. */
function About({ text, whole }: { text: string; whole?: boolean }) {
  const [open, setOpen] = useState(false);
  const [first, ...rest] = text.split(/\n{2,}/);
  const folded = rest.join("\n\n");
  const short = whole || (folded.length < 160 && !folded.includes("\n"));
  return (
    <div className="map-about">
      <Suspense fallback={<p>{first}</p>}>
        <MapMarkdown text={short ? text : first!} />
      </Suspense>
      {!short && (
        <>
          <Fold open={open}>
            <Suspense fallback={null}>
              <MapMarkdown text={folded} />
            </Suspense>
          </Fold>
          <button
            type="button"
            className="map-more"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? S.map.panel.less : S.map.panel.readMore}
          </button>
        </>
      )}
    </div>
  );
}

/** A value that gets the line under its label: a list, or more than half the panel's width. */
const isLong = (value: string) =>
  /, |、/.test(value) ||
  [...value].reduce((sum, letter) => sum + (letter > "\u2e80" ? 2 : 1), 0) > 28;

const SOURCE_KIND: Record<string, string> = {
  library: "library",
  packages: "package",
  plugins: "plugin",
};

/** The places a value names by their directories (`library/http, packages/core`), if it does. */
function placesNamed(value: string, nodes: NodeIndex): NodeSummary[] | null {
  const parts = value.split(/, |、/).map((part) => part.split("/"));
  if (!parts.every(([root, name]) => name !== undefined && root! in SOURCE_KIND)) return null;
  const wanted = new Set(parts.map(([root, name]) => `${SOURCE_KIND[root!]}:${name}`));
  const found = [...nodes.values()].filter((node) => node.source && wanted.has(node.source));
  return found.length === wanted.size ? found : null;
}

function FactValue({ fact, nodes, locale }: { fact: Fact; nodes: NodeIndex; locale: SiteLocale }) {
  const value = fact.value[locale];
  const places = placesNamed(value, nodes);
  if (places)
    return (
      <LongList
        items={places}
        first={12}
        className="map-names"
        render={(node) => (
          <li key={node.id}>
            <PlaceLink id={node.id}>{node.title[locale]}</PlaceLink>
          </li>
        )}
      />
    );
  if (!fact.path) return value;
  return (
    <a
      href={sourceUrl(fact.path, fact.line)}
      target="_blank"
      rel="noreferrer"
      title={`${fact.path}${fact.line === undefined ? "" : `:${fact.line}`}`}
    >
      {value}
    </a>
  );
}

/** What a thread touches, by layer, top to bottom as on the map; commands and plugins last. */
function threadLayers(thread: Iterable<string>, nodes: NodeIndex, locale: SiteLocale) {
  const all = [...thread].flatMap((id) => nodes.get(id) ?? []);
  const commands = all.filter((node) => node.kind === "command");
  const layers = REGION_IDS.map((region) => ({
    key: region as string,
    title: nodes.get(region)?.title[locale] ?? region,
    nodes: all.filter((node) => regionOf(node.id) === region && node.kind !== "command"),
  })).filter((layer) => layer.nodes.length > 0);
  if (commands.length > 0)
    layers.push({ key: "commands", title: S.map.panel.commands, nodes: commands });
  return layers;
}

function CodeList({ code, locale }: { code: readonly CodePlace[]; locale: SiteLocale }) {
  return (
    <LongList
      items={code}
      first={5}
      className="map-code"
      render={(place) => (
        <li key={`${place.path}#${place.symbol ?? ""}`}>
          <span>{place.role[locale]}</span>
          <SourceLink path={place.path} line={place.line} />
          {place.symbol && <code>{place.symbol}</code>}
        </li>
      )}
    />
  );
}

function PlaceList({ places, locale }: { places: readonly NodeSummary[]; locale: SiteLocale }) {
  return (
    <LongList
      items={places}
      first={8}
      className="map-parts"
      render={(place) => (
        <li key={place.id}>
          <PlaceLink id={place.id}>{place.title[locale]}</PlaceLink>
          {place.status !== "shipped" && (
            <span className="map-status">{S.map.status[place.status]}</span>
          )}
          <span>{place.line[locale]}</span>
        </li>
      )}
    />
  );
}

/** The first steps in their order, then the guides that go on from there. */
function Begin({
  title,
  steps,
  links,
  locale,
}: {
  title: string;
  steps: readonly Text[];
  links: readonly MapLink[];
  locale: SiteLocale;
}) {
  if (steps.length === 0) return <Links title={title} links={links} locale={locale} />;
  return (
    <Block title={title}>
      <ol className="map-begin">
        {steps.map((step, index) => (
          <li key={step.en}>
            <span className="map-number" aria-hidden="true">
              {index + 1}
            </span>
            {step[locale]}
          </li>
        ))}
      </ol>
      <LinkList links={links} locale={locale} />
    </Block>
  );
}

function Links({
  title,
  links,
  locale,
}: {
  title: string;
  links: readonly MapLink[];
  locale: SiteLocale;
}) {
  if (links.length === 0) return null;
  return (
    <Block title={title}>
      <LinkList links={links} locale={locale} />
    </Block>
  );
}

function LinkList({ links, locale }: { links: readonly MapLink[]; locale: SiteLocale }) {
  return (
    <LongList
      items={links}
      first={5}
      className="map-links"
      render={({ href, label }) => {
        const away = !href.startsWith("/");
        return (
          <li key={href}>
            <a
              href={away ? href : siteHref(href)}
              {...(away ? { target: "_blank", rel: "noreferrer" } : {})}
            >
              {label[locale]}
              <MapIcon name={away ? "arrowUpRight" : "chevronRight"} />
            </a>
          </li>
        );
      }}
    />
  );
}

/** The guides of the two kinds of Agent, and what else is written; a person's is the panel. */
function Guides({ footprint, locale }: { footprint: Footprint; locale: SiteLocale }) {
  return (["developer", "agent"] as const).map((reader) => {
    const { href, path, size } = footprint.guides[reader];
    // A Skill is known by its folder, a text beside it by its own name.
    const file =
      path
        ?.replace(/\/SKILL\.md$/, "")
        .split("/")
        .at(-1) ?? href[locale];
    const label = S.map.panel.guide(file, size[locale].toLocaleString(locale));
    const links = [
      { href: href[locale], label: { zh: label, en: label } },
      ...footprint.documents[reader].map((page) => ({
        href: page.href[locale],
        label: page.title,
      })),
    ];
    return <Links key={reader} title={S.map.panel.readers[reader]} links={links} locale={locale} />;
  });
}

/** Where a component is in the code and in the data folder. */
function MadeOf({
  footprint,
  nodes,
  locale,
}: {
  footprint: Footprint;
  nodes: NodeIndex;
  locale: SiteLocale;
}) {
  return (
    <>
      <Block title={S.map.panel.folders}>
        <LongList
          items={footprint.code}
          first={5}
          className="map-sizes"
          render={({ path, lines }) => (
            <li key={path}>
              <a className="map-source" href={sourceUrl(path)} target="_blank" rel="noreferrer">
                <BrokenPath path={path} />
              </a>
              <span>{S.map.panel.lines(lines.toLocaleString(locale))}</span>
            </li>
          )}
        />
      </Block>
      {footprint.data.length > 0 && (
        <Block title={S.map.panel.data}>
          <LongList
            items={footprint.data.flatMap((id) => nodes.get(id) ?? [])}
            first={5}
            className="map-names"
            render={(entry) => (
              <li key={entry.id}>
                <PlaceLink id={entry.id}>{entry.title[locale]}</PlaceLink>
              </li>
            )}
          />
        </Block>
      )}
    </>
  );
}

export function DetailPanel({
  node,
  nodes,
  footprint,
  thread,
  locale,
  onClose,
}: {
  node: NodeSummary;
  nodes: NodeIndex;
  /** Of a component, once the late chunk is there. */
  footprint: Footprint | undefined;
  /** What it is connected with, by id. */
  thread: ReadonlySet<string>;
  locale: SiteLocale;
  onClose: () => void;
}) {
  // Its numbers already say which libraries and packages a library or a package depends on, and
  // which way round.
  const compiled = node.kind === "library" || node.kind === "package";
  const layers = threadLayers(thread, nodes, locale).filter(({ key }) => {
    // Its footprint says what a capability has.
    if (node.kind === "capability") return key === "scenarios" || key === "entrances";
    return !compiled || (key !== "libraries" && key !== "engine");
  });
  const withCommands = layers.some((layer) => layer.key === "commands");
  const regions = new Set<RegionId>([regionOf(node.id)]);
  if (withCommands) regions.add("entrances");
  const details = useDetails([...regions]);
  const full = details.get(node.id);
  const facts = full?.facts ?? [];
  const parts = [...nodes.values()].filter((other) => other.parent === node.id);
  const parent = node.parent === null ? undefined : nodes.get(node.parent);
  const art = artOf(node.id, node.source);
  const icon = art ? null : iconOf(node);
  // Written for a person first; everything else on the map is a developer's already.
  const plain = node.kind === "capability" || node.kind === "part";
  const inside = parts.length > 0 && (
    <Block title={plain ? S.map.panel.can : S.map.panel.parts}>
      <PlaceList places={parts} locale={locale} />
    </Block>
  );
  const isGuide = ({ href }: MapLink) => !plain || !href.startsWith("/map/");
  const guides = full?.links?.filter(isGuide) ?? [];
  const reference = full?.links?.filter((link) => !isGuide(link)) ?? [];
  const built = (
    <>
      {footprint && <MadeOf footprint={footprint} nodes={nodes} locale={locale} />}
      {facts.length > 0 && (
        <Block title={S.map.panel.facts}>
          <dl className="map-facts">
            {facts.map((fact) => (
              <div key={fact.label.en} data-long={isLong(fact.value[locale]) ? "" : undefined}>
                <dt>{fact.label[locale]}</dt>
                <dd>
                  <FactValue fact={fact} nodes={nodes} locale={locale} />
                </dd>
              </div>
            ))}
          </dl>
        </Block>
      )}
      {layers.length > 0 && (
        <Block title={S.map.panel.connected}>
          <dl className="map-layers">
            {layers.map((layer) => (
              <div key={layer.key}>
                <dt>{layer.title}</dt>
                <dd>
                  <LongList
                    items={layer.nodes}
                    first={layer.key === "commands" ? 5 : 8}
                    className={layer.key === "commands" ? "map-commands" : "map-names"}
                    render={(other) => {
                      const registered =
                        layer.key === "commands" ? details.get(other.id)?.code?.[0] : undefined;
                      return (
                        <li key={other.id}>
                          <PlaceLink id={other.id}>{other.title[locale]}</PlaceLink>
                          {registered && (
                            <SourceLink path={registered.path} line={registered.line} />
                          )}
                        </li>
                      );
                    }}
                  />
                </dd>
              </div>
            ))}
          </dl>
        </Block>
      )}
      {full?.code && full.code.length > 0 && (
        <Block title={S.map.panel.code}>
          <CodeList code={full.code} locale={locale} />
        </Block>
      )}
    </>
  );
  return (
    <div className="map-detail">
      <header>
        <div className="map-detail-top">
          <p>
            {parent && node.kind === "part" ? (
              <PlaceLink id={parent.id}>
                <MapIcon name="chevronLeft" />
                {parent.title[locale]}
              </PlaceLink>
            ) : (
              S.map.kind[node.kind]
            )}
          </p>
          <button
            type="button"
            aria-label={S.map.panel.close}
            title={S.map.panel.close}
            onClick={onClose}
          >
            <MapIcon name="cross" />
          </button>
        </div>
        <h2>
          {art && <AppTileIcon art={art} size={32} />}
          {icon && <MapIcon name={icon} />}
          <span>{node.title[locale]}</span>
          {node.status !== "shipped" && (
            <span className="map-status">{S.map.status[node.status]}</span>
          )}
        </h2>
        <p className="map-detail-line">{node.line[locale]}</p>
      </header>
      {footprint?.principle && (
        <Block title={S.map.panel.principle}>
          <p className="map-principle">{footprint.principle[locale]}</p>
        </Block>
      )}
      {full?.more && <About key={node.id} text={full.more[locale]} whole={plain} />}
      {full?.caution && (
        <p className="map-caution">
          <MapIcon name="info" />
          <span>{full.caution[locale]}</span>
        </p>
      )}
      {plain ? (
        <>
          {inside}
          <Begin
            title={
              node.kind === "capability" || full?.begin ? S.map.panel.begin : S.map.panel.links
            }
            steps={full?.begin ?? []}
            links={guides}
            locale={locale}
          />
          {footprint && <Guides footprint={footprint} locale={locale} />}
          <details className="map-developers">
            <summary>{S.map.panel.developers}</summary>
            {built}
            <Links title={S.map.panel.reference} links={reference} locale={locale} />
          </details>
        </>
      ) : (
        <>
          {built}
          {inside}
          <Links title={S.map.panel.links} links={guides} locale={locale} />
        </>
      )}

      {parent && !plain && node.weight === 3 && (
        <p className="map-within">
          {S.map.panel.within} <PlaceLink id={parent.id}>{parent.title[locale]}</PlaceLink>
        </p>
      )}
    </div>
  );
}
