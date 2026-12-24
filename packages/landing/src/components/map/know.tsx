/**
 * Good to know: the defaults that need attention, the version numbers with the way of a release,
 * and the kinds of documents. Three parts that stay folded until somebody asks.
 */
import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Fact, MapLink, Text } from "../../../../docs/map/src/types";
import { siteHref } from "../../lib/map/address";
import { MAP_ITEMS } from "../../lib/map/items";
import {
  DOC_KINDS,
  RULE_WORDS,
  VERSION_RULE,
  VERSIONS,
  defaultGroups,
  whereToChange,
} from "../../lib/map/know";
import { BY_HAND, RELEASE_RUNS } from "../../lib/map/release";
import { S } from "../../lib/strings";
import { useDetails } from "./panel";
import { SourceLink, sourceUrl } from "./source-link";
import { useMapState } from "./state";
import "./know.css";

/** Text with its `code` set as code. */
const inline = (text: string) =>
  text.split("`").map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part));

/** A place, or one of the page's own items, as a button that opens the panel. */
function Name({ id }: { id: string }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle, marks } = useMapState();
  const text = nodes.get(id) ?? MAP_ITEMS[id];
  if (!text) return null;
  const mark = marks?.get(id);
  return (
    <button type="button" aria-pressed={selected === id} onClick={() => toggle(id)}>
      {text.title[locale]}
      {mark !== undefined && <span className="map-mark">{mark}</span>}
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

/** Pages of the documentation, for a row that says no more itself. */
function DocLinks({ links }: { links: readonly MapLink[] }) {
  const { locale } = useSiteLocale();
  return (
    <>
      {RULE_WORDS.see[locale]}
      {links.map(({ href, label }, index) => (
        <span key={href}>
          {index > 0 && " · "}
          <a href={siteHref(href)}>{label[locale]}</a>
        </span>
      ))}
    </>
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

function Defaults() {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const details = useDetails(["rules"]);
  const { setting, value, why, where } = RULE_WORDS;
  return (
    <Table heads={[setting, value, why, where]}>
      {defaultGroups(nodes).map(({ id, title, ids }) => (
        <tbody key={id}>
          <tr>
            <th colSpan={4} scope="rowgroup">
              {title[locale]}
            </th>
          </tr>
          {ids.map((one) => {
            const node = details.get(one);
            const change = node && whereToChange(node, locale);
            const docs = node?.links?.filter(({ href }) => href.startsWith("/")) ?? [];
            return (
              <TableRow
                key={one}
                id={one}
                cells={[
                  [value, node?.facts && <Values facts={node.facts} />],
                  [why, nodes.get(one)?.line[locale]],
                  [where, change ? inline(change) : docs.length > 0 && <DocLinks links={docs} />],
                ]}
              />
            );
          })}
        </tbody>
      ))}
    </Table>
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

export function Know() {
  const { nodes, selected } = useMapState();
  const holder =
    selected && PARTS.find(({ places }) => places.some((place) => selected.startsWith(place)))?.id;
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  // An address in here opens the part it lies in.
  useEffect(() => {
    if (holder) setOpen((before) => new Set([...before, holder]));
  }, [holder]);
  const words = S.map.know;
  const counts = {
    defaults: defaultGroups(nodes).reduce((all, { ids }) => all + ids.length, 0),
    versions: VERSIONS.length,
    docs: DOC_KINDS.length,
  };
  return (
    <div className="know">
      {PARTS.map(({ id, Body }) => (
        <details
          key={id}
          open={open.has(id)}
          onToggle={(event) => {
            const now = event.currentTarget.open;
            setOpen((before) => {
              if (before.has(id) === now) return before;
              const next = new Set(before);
              if (now) next.add(id);
              else next.delete(id);
              return next;
            });
          }}
        >
          <summary>
            <h3>{words[id].title}</h3>
            <span>{counts[id]}</span>
            <p>{words[id].line}</p>
          </summary>
          {open.has(id) && <Body />}
        </details>
      ))}
    </div>
  );
}
