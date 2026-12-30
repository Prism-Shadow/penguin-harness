/**
 * Whether each module has its three documents: one for a person, one for a coding agent that
 * changes it, one for an Agent that uses it. The build finds them (packages/docs/map): what it
 * does not find is missing here too.
 */
import type { CSSProperties } from "react";
import { CheckIcon, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { CheckedDocument, Reader } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import { LAYERS } from "../../../lib/map/layers";
import { S } from "../../../lib/strings";
import { ModuleIcon } from "../architecture/diagram";
import "./checklist.css";

const READERS: readonly Reader[] = ["person", "developer", "agent"];
const rows = Object.values(world.checklist);
const done = (reader: Reader) => rows.filter((documents) => documents[reader]).length;
const byId = new Map(world.nodes.map((node) => [node.id, node]));

function Document({ page }: { page: CheckedDocument | null | undefined }) {
  const { locale } = useSiteLocale();
  if (!page) return <span className="ck-none">{S.map.checklist.none}</span>;
  const href = page.href[locale];
  const away = !href.startsWith("/");
  return (
    <a
      href={away ? href : siteHref(href)}
      {...(away ? { target: "_blank", rel: "noreferrer" } : {})}
    >
      <CheckIcon />
      <span>{page.title[locale]}</span>
    </a>
  );
}

export function Checklist() {
  const { locale } = useSiteLocale();
  const words = S.map.checklist;
  return (
    <>
      <ul className="ck-counts">
        {READERS.map((reader) => (
          <li key={reader}>
            {words.readers[reader]}
            <b>
              {done(reader)}/{rows.length}
            </b>
          </li>
        ))}
      </ul>
      <table className="map-card ck">
        <thead>
          <tr>
            <th scope="col">{words.module}</th>
            {READERS.map((reader) => (
              <th key={reader} scope="col">
                {words.readers[reader]}
              </th>
            ))}
          </tr>
        </thead>
        {LAYERS.map(({ id: layer, group, modules }) => (
          <tbody key={layer} style={{ "--g": `var(--map-${layer})` } as CSSProperties}>
            <tr className="ck-layer">
              <th colSpan={4} scope="rowgroup">
                {byId.get(group)?.title[locale]}
              </th>
            </tr>
            {modules.map((node) => (
              <tr key={node.id}>
                <th scope="row">
                  <span>
                    <ModuleIcon node={node} />
                    {node.title[locale]}
                  </span>
                </th>
                {READERS.map((reader) => (
                  <td key={reader} data-reader={words.readers[reader]}>
                    <Document page={world.checklist[node.id]?.[reader]} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </>
  );
}
