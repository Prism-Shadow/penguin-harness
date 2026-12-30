/**
 * Whether each component has its three documents: one for a person, one for a coding agent that
 * changes it, one for an Agent that uses it. The build finds them (packages/docs/map): what it
 * does not find is missing here too.
 */
import { CheckIcon, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { CheckedDocument, NodeSummary, Reader } from "../../../../../docs/map/src/types";
import { siteHref } from "../../../lib/map/address";
import { world } from "../../../lib/map/data";
import { S } from "../../../lib/strings";
import "./checklist.css";

const READERS: readonly Reader[] = ["person", "developer", "agent"];
const checked = world.nodes.filter(({ id }) => id in world.checklist);
const done = (reader: Reader) => checked.filter(({ id }) => world.checklist[id]![reader]).length;
/** Two tables side by side, or below each other as one list. */
const half = Math.ceil(checked.length / 2);

function Document({ page }: { page: CheckedDocument | null }) {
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

function Half({ components }: { components: readonly NodeSummary[] }) {
  const { locale } = useSiteLocale();
  const words = S.map.checklist;
  return (
    <table>
      <thead>
        <tr>
          <th scope="col">{words.component}</th>
          {READERS.map((reader) => (
            <th key={reader} scope="col">
              {words.readers[reader]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {components.map(({ id, title }) => (
          <tr key={id}>
            <th scope="row">{title[locale]}</th>
            {READERS.map((reader) => (
              <td key={reader} data-reader={words.readers[reader]}>
                <Document page={world.checklist[id]![reader]} />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Checklist() {
  const words = S.map.checklist;
  return (
    <>
      <p>
        {READERS.map((reader) =>
          words.done(words.readers[reader], done(reader), checked.length),
        ).join(S.map.comma)}
      </p>
      <div className="map-card ck">
        <Half components={checked.slice(0, half)} />
        <Half components={checked.slice(half)} />
      </div>
    </>
  );
}
