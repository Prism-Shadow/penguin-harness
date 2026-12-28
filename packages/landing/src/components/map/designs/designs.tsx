/**
 * The key designs: one idea to a figure, all of them variations of one picture (parts.tsx). The
 * claim and the sentence under it are the place's own (packages/docs/map/content/designs.ts), and
 * its details open like those of any other place.
 */
import type { ComponentType } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";
import { AnyModel } from "./any-model";
import { Evolve } from "./evolve";
import { HotUpdate } from "./hot-update";
import { OutputToDisk } from "./output-to-disk";
import { Plugins } from "./plugins";
import { SkillsOnDemand } from "./skills-on-demand";
import { StableStart } from "./stable-start";
import { Subagents } from "./subagents";
import { Trace } from "./trace";
import { TwoGates } from "./two-gates";
import "./designs.css";

const DESIGNS = "engine/designs";

/** The chapters in reading order, and in each the places with their figures. */
const CHAPTERS: readonly {
  id: "context" | "trust" | "grow";
  figures: readonly (readonly [string, ComponentType])[];
}[] = [
  {
    id: "context",
    figures: [
      ["output-to-disk", OutputToDisk],
      ["skills-on-demand", SkillsOnDemand],
      ["stable-start", StableStart],
      ["subagents", Subagents],
    ],
  },
  {
    id: "trust",
    figures: [
      ["two-gates", TwoGates],
      ["trace", Trace],
      ["hot-update", HotUpdate],
    ],
  },
  {
    id: "grow",
    figures: [
      ["tools-for-any-model", AnyModel],
      ["plugins", Plugins],
      ["evolve", Evolve],
    ],
  },
];

function Design({ id, Figure }: { id: string; Figure: ComponentType }) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const node = nodes.get(id);
  if (!node) return null;
  return (
    <article className="dg map-card" data-design={id} aria-labelledby={`dg-${id}`}>
      <header>
        {/* A claim of two halves breaks between them. */}
        <h4 id={`dg-${id}`}>
          {node.title[locale].split(/(?<=，|, )/).map((half) => (
            <span key={half}>{half}</span>
          ))}
        </h4>
        <p>{node.line[locale]}</p>
        <button
          type="button"
          aria-pressed={selected === id}
          aria-label={S.map.designs.about(node.title[locale])}
          onClick={() => toggle(id)}
        >
          {S.map.designs.more}
          <MapIcon name="chevronRight" />
        </button>
      </header>
      <div className="dg-figure">
        <Figure />
      </div>
    </article>
  );
}

export function Designs() {
  return CHAPTERS.map(({ id, figures }) => (
    <section key={id} className="dg-chapter" aria-labelledby={`dg-chapter-${id}`}>
      <h3 id={`dg-chapter-${id}`}>{S.map.designs.chapters[id]}</h3>
      {figures.map(([name, Figure]) => (
        <Design key={name} id={`${DESIGNS}/${name}`} Figure={Figure} />
      ))}
    </section>
  ));
}
