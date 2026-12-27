/**
 * Good to know: the defaults that need attention, the version numbers with the way of a release,
 * and the kinds of documents. One switch, one table at a time.
 */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { IconName } from "../../../../ui/src/components/icons/icons";
import type { Fact, Text } from "../../../../docs/map/src/types";
import { MAP_ITEMS } from "../../lib/map/items";
import {
  DOC_KINDS,
  RULE_WORDS,
  VERSION_RULE,
  VERSIONS,
  defaultGroups,
  valueBeside,
} from "../../lib/map/know";
import { BY_HAND, RELEASE_RUNS } from "../../lib/map/release";
import { S } from "../../lib/strings";
import { MapIcon } from "./map-icon";
import { useDetails } from "./panel";
import { SourceLink, sourceUrl } from "./source-link";
import { useMapState } from "./state";
import { Switch } from "./switch";
import "./know.css";

/** A place, or one of the page's own items, as a button that opens the panel. */
function Name({ id }: { id: string }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const text = nodes.get(id) ?? MAP_ITEMS[id];
  if (!text) return null;
  return (
    <button type="button" aria-pressed={selected === id} onClick={() => toggle(id)}>
      {text.title[locale]}
    </button>
  );
}

/** Values read from the code, each a link to its line. */
function Values({ facts, bare }: { facts: readonly Fact[]; bare?: boolean }) {
  const { locale } = useSiteLocale();
  return (
    <ul className="know-values">
      {facts.map((fact) => (
        <li key={fact.label.en}>
          {!bare && <span>{fact.label[locale]} </span>}
          {fact.path ? (
            <a
              href={sourceUrl(fact.path, fact.line)}
              target="_blank"
              rel="noreferrer"
              title={fact.path}
            >
              {fact.value[locale]}
            </a>
          ) : (
            <b>{fact.value[locale]}</b>
          )}
        </li>
      ))}
    </ul>
  );
}

function Table({ heads, children }: { heads: readonly Text[]; children: ReactNode }) {
  const { locale } = useSiteLocale();
  return (
    <table className="know-table">
      <thead>
        <tr>
          {heads.map((head) => (
            <th key={head.en} scope="col">
              {head[locale]}
            </th>
          ))}
        </tr>
      </thead>
      {children}
    </table>
  );
}

/** A row: its place's name opens the place, the cells follow in the order of the heads. */
function TableRow({ id, cells }: { id: string; cells: readonly (readonly [Text, ReactNode])[] }) {
  const { locale } = useSiteLocale();
  const { selected } = useMapState();
  return (
    <tr data-state={selected === id ? "on" : undefined}>
      <th scope="row">
        <Name id={id} />
      </th>
      {/* On a phone a cell stands under the row's name and says itself what it is. */}
      {cells.map(([head, cell]) => (
        <td key={head.en} data-head={head[locale]}>
          {cell || <span aria-label={RULE_WORDS.none[locale]}>–</span>}
        </td>
      ))}
    </tr>
  );
}

const RISK_ICONS: Readonly<Record<string, IconName>> = {
  money: "coin",
  access: "keyOff",
  loss: "archive",
  other: "info",
};

/** The defaults by what is at stake: a name and today's value. Why and where to change it: a click. */
function Defaults() {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const details = useDetails(["rules"]);
  return (
    <div className="know-risks">
      {defaultGroups(nodes).map(({ id, title, ids }) => (
        <section key={id} aria-labelledby={`know-${id}`}>
          <h3 id={`know-${id}`}>
            <MapIcon name={RISK_ICONS[id] ?? "info"} />
            {title[locale]}
          </h3>
          <ul>
            {ids.map((one) => {
              const value = valueBeside(details.get(one), locale);
              return (
                <li key={one}>
                  <button type="button" aria-pressed={selected === one} onClick={() => toggle(one)}>
                    <span>{nodes.get(one)!.title[locale]}</span>
                    {value && <b>{value}</b>}
                    <MapIcon name="chevronRight" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Versions() {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const details = useDetails(["rules"]);
  const { version, comparedBy, form, example } = RULE_WORDS;
  return (
    <>
      {RELEASE_RUNS.map(({ id, title, steps }) => (
        <section key={id} className="know-run">
          <h3>{title[locale]}</h3>
          <ol>
            {steps.map((jobs) => (
              <li key={jobs[0]}>
                {jobs.map((job) => (
                  <div key={job}>
                    <Name id={job} />
                    {BY_HAND.has(job) && <small>{S.map.know.byHand}</small>}
                  </div>
                ))}
              </li>
            ))}
          </ol>
        </section>
      ))}
      <p className="know-rule">
        <Name id={VERSION_RULE} /> {nodes.get(VERSION_RULE)?.line[locale]}
      </p>
      <Table heads={[version, comparedBy, form, example]}>
        <tbody>
          {VERSIONS.map((row) => {
            // Of its numbers the ones that are versions: a count of files is none.
            const facts = (details.get(row.id)?.facts ?? []).filter(({ path }) => path);
            return (
              <TableRow
                key={row.id}
                id={row.id}
                cells={[
                  [comparedBy, row.comparedBy[locale]],
                  [form, <code key="form">{row.form[locale]}</code>],
                  [example, facts.length > 0 && <Values facts={facts} bare={facts.length === 1} />],
                ]}
              />
            );
          })}
        </tbody>
      </Table>
    </>
  );
}

function Docs() {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const details = useDetails(["rules"]);
  const { docs, reader, contents, place } = RULE_WORDS;
  return (
    <Table heads={[docs, reader, contents, place]}>
      <tbody>
        {DOC_KINDS.map((kind) => (
          <TableRow
            key={kind.id}
            id={kind.id}
            cells={[
              [reader, kind.reader[locale]],
              [contents, nodes.get(kind.id)?.line[locale]],
              [
                place,
                <ul key="places" className="know-values">
                  {details.get(kind.id)?.code?.map(({ path }) => (
                    <li key={path}>
                      <SourceLink path={path} />
                    </li>
                  ))}
                </ul>,
              ],
            ]}
          />
        ))}
      </tbody>
    </Table>
  );
}

const PARTS = [
  { id: "defaults", places: ["rules/defaults"], Body: Defaults },
  { id: "versions", places: ["rules/versions", "rules/release", "release:"], Body: Versions },
  { id: "docs", places: ["rules/docs"], Body: Docs },
] as const;
type PartId = (typeof PARTS)[number]["id"];

export function Know() {
  const { selected } = useMapState();
  const holder =
    selected && PARTS.find(({ places }) => places.some((place) => selected.startsWith(place)))?.id;
  const [chosen, setChosen] = useState<PartId>("defaults");
  // An address in here shows the view it lies in.
  useEffect(() => {
    if (holder) setChosen(holder);
  }, [holder]);
  const words = S.map.know;
  const { Body } = PARTS.find(({ id }) => id === chosen)!;
  return (
    <Switch<PartId>
      label={words.views}
      options={PARTS.map(({ id }) => ({ id, title: words[id].title }))}
      value={chosen}
      onChange={setChosen}
      className="know map-card"
    >
      <Body />
    </Switch>
  );
}
