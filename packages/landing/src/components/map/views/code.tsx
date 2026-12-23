/**
 * Where is it in the repository, and how big has it grown? Above, the modules in titled blocks
 * as the Spring Framework draws its own; below, the CLI as a tree of its commands.
 */
import { useState } from "react";
import type { CSSProperties } from "react";
import { Fold, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { MapNode, NodeSummary } from "../../../../../docs/map/src/types";
import {
  BUDGET_TITLES,
  CLI,
  CODE_WORDS,
  code,
  commandGroups,
  moduleFrames,
  relationsOf,
} from "../../../lib/map/views/code";
import type { ViewProps } from "../../../lib/map/views/types";
import { MapIcon } from "../map-icon";
import { useDetails } from "../panel";
import { Box, Boxes, Diagram, Layer, useDiagram } from "./kit";
import "./code.css";

const grouped = (count: number) => count.toLocaleString("en-US");

/** The four numbers that may not grow unnoticed, each against its limit. */
function Budgets({ budgets }: Pick<ViewProps, "budgets">) {
  const { locale } = useSiteLocale();
  return (
    <ul className="mv-code-budgets" aria-label={CODE_WORDS.limits[locale]}>
      {budgets.map(({ key, value, limit }) => (
        <li key={key} data-over={value > limit ? "" : undefined}>
          <span>{BUDGET_TITLES[key][locale]}</span>
          <b>
            {value} / {limit}
          </b>
          <i style={{ "--share": Math.min(1, value / limit) } as CSSProperties} />
        </li>
      ))}
    </ul>
  );
}

/** Rows as even as they can be, of eight modules at most. */
const perRow = (count: number) => Math.ceil(count / Math.ceil(count / 8));

function Modules({ nodes, index, selected }: ViewProps) {
  const { locale } = useSiteLocale();
  const { uses, usedBy } = relationsOf(selected, nodes, index);
  const relation = (id: string) =>
    uses.has(id) ? "mv-code-uses" : usedBy.has(id) ? "mv-code-used-by" : undefined;
  return (
    <>
      <div className="mv-code-modules">
        {moduleFrames(nodes).map(({ id, place, title, tone, modules }) => (
          <div
            key={id}
            className={`mv-code-block mv-code-${id}`}
            style={{ "--columns": perRow(modules.length) } as CSSProperties}
          >
            <Layer id={place} title={title} tone={tone} count={modules.length}>
              <Boxes ids={modules.map((module) => module.id)}>
                {(module) => (
                  <Box id={module} className={relation(module)}>
                    <small>
                      {grouped(nodes.get(module)?.size ?? 0)} {CODE_WORDS.lines[locale]}
                    </small>
                  </Box>
                )}
              </Boxes>
            </Layer>
          </div>
        ))}
      </div>
      <p className="mv-code-relations">
        {uses.size + usedBy.size === 0 ? (
          CODE_WORDS.howToRead[locale]
        ) : (
          <>
            <span className="mv-code-uses">
              {CODE_WORDS.uses[locale]} {uses.size}
            </span>
            <span className="mv-code-used-by">
              {CODE_WORDS.usedBy[locale]} {usedBy.size}
            </span>
          </>
        )}
      </p>
    </>
  );
}

const factOf = (node: MapNode | undefined, label: string) =>
  node?.facts?.find((fact) => fact.label.en === label);

function Command({ node, details }: { node: NodeSummary; details: MapNode | undefined }) {
  const { locale, stateOf, toggle, markOf } = useDiagram();
  const [open, setOpen] = useState(false);
  const word = node.title.en.replace(/^penguin /, "");
  const below = factOf(details, "Subcommands")?.value.en.split(", ") ?? [];
  const file = factOf(details, "Registered in")?.path;
  const state = stateOf(node.id);
  const mark = markOf(node.id);
  return (
    <li>
      <div className="mv-code-command" data-state={state}>
        <button
          type="button"
          className="mv-code-word"
          data-box={node.id}
          aria-pressed={state === "on"}
          onClick={() => toggle(node.id)}
        >
          <b>{word}</b>
          <span>{node.line[locale]}</span>
          {mark !== undefined && <span className="mv-mark">{mark}</span>}
        </button>
        {file && <span className="mv-code-file">{file}</span>}
        {below.length > 0 && (
          <button
            type="button"
            className="mv-code-fold"
            aria-expanded={open}
            aria-label={`${word}: ${CODE_WORDS.subcommands[locale]}`}
            onClick={() => setOpen(!open)}
          >
            {below.length}
            <MapIcon name="chevronDown" />
          </button>
        )}
      </div>
      {below.length > 0 && (
        <Fold open={open}>
          <ul>
            {below.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </Fold>
      )}
    </li>
  );
}

function Commands({ nodes, budgets }: ViewProps) {
  const { locale } = useSiteLocale();
  const details = useDetails(["entrances"]);
  return (
    <Layer
      id={CLI}
      tone="entrance"
      count={budgets.find(({ key }) => key === "commands")?.value}
      className="mv-code-cli"
    >
      <div className="mv-code-terminal">
        <p>
          <b>penguin</b> &lt;command&gt;
        </p>
        {commandGroups(nodes).map(({ title, commands }) => (
          <section key={title.en}>
            <h3>{title[locale]}</h3>
            <ul>
              {commands.map((node) => (
                <Command key={node.id} node={node} details={details.get(node.id)} />
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Layer>
  );
}

export function CodeView(props: ViewProps) {
  return (
    <Diagram id="code" data={code} view={props}>
      <Budgets budgets={props.budgets} />
      <Modules {...props} />
      <Commands {...props} />
    </Diagram>
  );
}
