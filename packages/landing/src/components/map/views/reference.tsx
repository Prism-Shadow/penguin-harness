/** Plain reference tables, for the Conventions view and under the Release view. */
import type { ReactNode } from "react";
import { siteHref } from "../../../lib/map/address";
import type { Fact, MapLink, Text } from "../../../../../docs/map/src/types";
import { RULE_WORDS } from "../../../lib/map/views/conventions";
import { sourceUrl } from "../source-link";
import { useDiagram } from "./kit";
import "./reference.css";

/** Text with its `code` set as code. */
export function Inline({ text }: { text: string }) {
  return text.split("`").map((part, index) => (index % 2 ? <code key={index}>{part}</code> : part));
}

/** Values read from the code, each a link to its line. */
export function Values({ facts, bare }: { facts: readonly Fact[]; bare?: boolean }) {
  const { locale } = useDiagram();
  return (
    <ul className="mv-values">
      {facts.map((fact) => (
        <li key={fact.label.en}>
          {!bare && <span>{fact.label[locale]}</span>}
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
export function DocLinks({ links }: { links: readonly MapLink[] }) {
  const { locale } = useDiagram();
  return (
    <span className="mv-links">
      {RULE_WORDS.see[locale]}
      {links.map(({ href, label }) => (
        <a key={href} href={siteHref(href)}>
          {label[locale]}
        </a>
      ))}
    </span>
  );
}

export function RefTable({ heads, children }: { heads: readonly Text[]; children: ReactNode }) {
  const { locale } = useDiagram();
  return (
    <table className="mv-table">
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
export function RefRow({
  id,
  cells,
}: {
  id: string;
  cells: readonly (readonly [Text, ReactNode])[];
}) {
  const { textOf, stateOf, markOf, toggle, locale } = useDiagram();
  const text = textOf(id);
  if (!text) return null;
  const state = stateOf(id);
  const mark = markOf(id);
  return (
    <tr data-state={state}>
      <th scope="row">
        <button
          type="button"
          data-box={id}
          aria-pressed={state === "on"}
          onClick={() => toggle(id)}
        >
          {text.title[locale]}
          {mark !== undefined && <span className="mv-mark">{mark}</span>}
        </button>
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
