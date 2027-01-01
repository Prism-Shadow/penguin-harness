/**
 * What the build has checked in the code (packages/docs/map), as ticks that lead to the proof:
 * the three documents of every module, and the mirror of everything fetched from outside. What
 * the build does not find is missing here too.
 */
import type { CSSProperties, ReactNode } from "react";
import { CheckIcon, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { Reader } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { parts } from "../../../lib/map/parts-data";
import { LAYERS } from "../../../lib/map/layers";
import { S } from "../../../lib/strings";
import { MapIcon, NodeIcon } from "../map-icon";
import "./checklist.css";

const READERS: readonly Reader[] = ["person", "developer", "agent"];
const documents = Object.values(parts.checklist);

/** Of all the ticks there can be, those that are there. */
const ticks = [
  ...documents.flatMap((row) => READERS.map((reader) => row[reader])),
  ...parts.downloads.flatMap(({ mirror, fallback }) => [mirror, fallback]),
];
export const covered = { done: ticks.filter(Boolean).length, of: ticks.length };

/** A tick that opens what it stands for, or a cross; what it says is read out and shown on hover. */
function Tick({ href, name }: { href: string | null | undefined; name: string }) {
  if (!href) {
    const { none } = S.map.checklist;
    return (
      <span className="ck-none" role="img" aria-label={none} title={none}>
        <MapIcon name="cross" />
      </span>
    );
  }
  const away = !href.startsWith("/");
  return (
    <a
      href={away ? href : siteHref(href)}
      aria-label={name}
      title={name}
      {...(away ? { target: "_blank", rel: "noreferrer" } : {})}
    >
      <CheckIcon />
    </a>
  );
}

interface Column {
  title: string;
  done: number;
}

function Check(props: {
  title: string;
  subject: string;
  columns: readonly Column[];
  of: number;
  children: ReactNode;
}) {
  return (
    <section className="ck" aria-label={props.title}>
      <h3>{props.title}</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">{props.subject}</th>
            {props.columns.map(({ title, done }) => (
              <th key={title} scope="col">
                {title}
                <b>
                  {done}/{props.of}
                </b>
              </th>
            ))}
          </tr>
        </thead>
        {props.children}
      </table>
    </section>
  );
}

export function Checklist() {
  const { locale } = useSiteLocale();
  const words = S.map.checklist;
  const { downloads } = parts;
  return (
    <div className="ck-both">
      <Check
        title={words.documents}
        subject={words.module}
        of={documents.length}
        columns={READERS.map((reader) => ({
          title: words.readers[reader],
          done: documents.filter((row) => row[reader]).length,
        }))}
      >
        {LAYERS.map(({ id: layer, modules }) => (
          <tbody key={layer} style={{ "--g": `var(--map-${layer})` } as CSSProperties}>
            {modules.map((node) => (
              <tr key={node.id}>
                <th scope="row">
                  <span>
                    <NodeIcon node={node} />
                    {node.title[locale]}
                  </span>
                </th>
                {READERS.map((reader) => {
                  const page = parts.checklist[node.id]?.[reader];
                  return (
                    <td key={reader}>
                      <Tick href={page?.href[locale]} name={page?.title[locale] ?? ""} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        ))}
      </Check>
      {downloads.length > 0 && (
        <Check
          title={words.downloads}
          subject={words.download}
          of={downloads.length}
          columns={[
            { title: words.mirror, done: downloads.filter(({ mirror }) => mirror).length },
            { title: words.fallback, done: downloads.filter(({ fallback }) => fallback).length },
          ]}
        >
          <tbody>
            {downloads.map(({ id, title, origin, mirror, fallback }) => (
              <tr key={id}>
                <th scope="row">
                  <span>
                    {title[locale]}
                    <small>{origin[locale]}</small>
                  </span>
                </th>
                <td>
                  <Tick href={mirror} name={words.proof(title[locale], words.mirror)} />
                </td>
                <td>
                  <Tick href={fallback} name={words.proof(title[locale], words.fallback)} />
                </td>
              </tr>
            ))}
          </tbody>
        </Check>
      )}
    </div>
  );
}
