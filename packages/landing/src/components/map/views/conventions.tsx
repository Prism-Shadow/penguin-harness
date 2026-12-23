/**
 * What must I know before I rely on it? Three plain reference tables: the defaults that need
 * attention by what is at stake, the version numbers, and the kinds of documents.
 */
import type { ReactNode } from "react";
import {
  DOC_KINDS,
  RULE_WORDS,
  VERSION_RULE,
  conventions,
  defaultGroups,
  whereToChange,
} from "../../../lib/map/views/conventions";
import type { ViewProps } from "../../../lib/map/views/types";
import { useDetails } from "../panel";
import { SourceLink } from "../source-link";
import { Box, Diagram, Layer, useDiagram } from "./kit";
import { DocLinks, Inline, RefRow, RefTable, Values } from "./reference";
import { VersionTable } from "./version-table";

const { setting, value, why, where, reader, contents, place } = RULE_WORDS;

function Defaults({ nodes }: Pick<ViewProps, "nodes">) {
  const { locale } = useDiagram();
  const details = useDetails(["rules"]);
  return (
    <RefTable heads={[setting, value, why, where]}>
      {defaultGroups(nodes).map(({ id, title, ids }) => (
        <tbody key={id}>
          <tr className="mv-table-group">
            <th colSpan={4} scope="rowgroup">
              {title[locale]}
            </th>
          </tr>
          {ids.map((one) => {
            const node = details.get(one);
            const change = node && whereToChange(node, locale);
            const docs = node?.links?.filter(({ href }) => href.startsWith("/")) ?? [];
            return (
              <RefRow
                key={one}
                id={one}
                cells={[
                  [value, node?.facts && <Values facts={node.facts} />],
                  [why, nodes.get(one)?.line[locale]],
                  [
                    where,
                    change ? (
                      <Inline text={change} />
                    ) : (
                      docs.length > 0 && <DocLinks links={docs} />
                    ),
                  ],
                ]}
              />
            );
          })}
        </tbody>
      ))}
    </RefTable>
  );
}

function Docs({ nodes }: Pick<ViewProps, "nodes">) {
  const { locale } = useDiagram();
  const details = useDetails(["rules"]);
  return (
    <RefTable heads={[RULE_WORDS.docs, reader, contents, place]}>
      <tbody>
        {DOC_KINDS.map((kind) => {
          const node = details.get(kind.id);
          return (
            <RefRow
              key={kind.id}
              id={kind.id}
              cells={[
                [reader, kind.reader[locale]],
                [contents, nodes.get(kind.id)?.line[locale]],
                [
                  place,
                  <ul key="places" className="mv-values">
                    {node?.code?.map(({ path }) => (
                      <li key={path}>
                        <SourceLink path={path} />
                      </li>
                    ))}
                  </ul>,
                ],
              ]}
            />
          );
        })}
      </tbody>
    </RefTable>
  );
}

function Table({ id, children }: { id: string; children: ReactNode }) {
  return (
    <div id={id.slice("rules/".length)} className="mv-ref">
      <Layer id={id} tone="outside">
        {children}
      </Layer>
    </div>
  );
}

export function ConventionsView(props: ViewProps) {
  return (
    <Diagram id="conventions" data={conventions} view={props}>
      <Table id="rules/defaults">
        <Defaults nodes={props.nodes} />
      </Table>
      <Table id="rules/versions">
        <Box id={VERSION_RULE} line className="mv-rule" />
        <VersionTable />
      </Table>
      <Table id="rules/docs">
        <Docs nodes={props.nodes} />
      </Table>
    </Diagram>
  );
}
