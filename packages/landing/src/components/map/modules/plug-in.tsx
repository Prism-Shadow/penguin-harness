/**
 * How a module plugs in: plugins and the product's own modules at the left, the kernel that checks
 * them, and the slots at the right. A chosen plugin lights the slots it fills, a chosen slot lights
 * who fills it; one line beneath says more about what is chosen.
 */
import { Fragment } from "react";
import type { CSSProperties } from "react";
import { pluginArtOf, useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { world } from "../../../lib/map/data";
import {
  OWN,
  PLUGINS,
  SLOT_GROUPS,
  choiceOf,
  filledBy,
  litBy,
  markOf,
} from "../../../lib/map/modules";
import type { Choice } from "../../../lib/map/modules";
import { grouped } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { PlaceLink } from "../place-link";
import { SourceLink } from "../source-link";
import { useMapState } from "../state";
import { Arrow } from "./arrow";

const KERNEL = "engine/update/modules";
/** The line icon of each plugin that has no artwork of its own. */
const ICONS: Record<string, IconName> = {
  "multimodal-tools": "sparkles",
  "computer-use": "keyboard",
  goal: "target",
  "sandbox-bwrap": "shieldHalf",
  [OWN]: "blocks",
};

/** The tree the kernel checks: the product's own modules, and a plugin's among them. */
const TREE = { root: 80, mids: [44, 116], leaves: [16, 56, 104, 144], tops: [2, 62, 122] } as const;
function Tree() {
  const { root, mids, leaves, tops } = TREE;
  const way = (from: number, to: number, row: number) =>
    `M${from} ${tops[row]! + 26}v17H${to}V${tops[row + 1]!}`;
  const node = (x: number, row: number, plugin = false) => (
    <g key={`${row} ${x}`} transform={`translate(${x - 13} ${tops[row]!})`}>
      <rect width="26" height="26" rx="7" data-plugin={plugin ? "" : undefined} />
      <path d="M8 13.5l3.5 3.5 6.5-7" />
    </g>
  );
  return (
    <svg className="mo-tree" viewBox="0 0 160 150" aria-hidden="true">
      <path
        className="mo-ways"
        d={[
          ...mids.map((x) => way(root, x, 0)),
          ...leaves.map((x, index) => way(mids[index < 2 ? 0 : 1], x, 1)),
        ].join("")}
      />
      {node(root, 0)}
      {mids.map((x) => node(x, 1))}
      {leaves.map((x) => node(x, 2, x === leaves[3]))}
    </svg>
  );
}

/** What is chosen, in one line. */
function About({ choice, name }: { choice: Choice; name: string }) {
  const words = S.map.modules;
  if (choice.slot) {
    const { own, plugins } = filledBy(world.slots, choice.slot);
    return (
      <>
        <b>{name}</b>
        <span>{words.filled(own, plugins)}</span>
        <span className="mo-codes">
          {choice.slot.codes.map((code) => (
            <code key={code}>{code}</code>
          ))}
        </span>
      </>
    );
  }
  const paths = choice.from === OWN ? ["library", "packages"] : [`plugins/${choice.from}`];
  return (
    <>
      <b>{name}</b>
      {choice.from !== OWN && (
        <PlaceLink id={`extensions/plugins/${choice.from}`} still>
          {words.about}
        </PlaceLink>
      )}
      <span className="mo-codes">
        {paths.map((path) => (
          <SourceLink key={path} path={path} />
        ))}
      </span>
    </>
  );
}

export function PlugIn({ mark, onMark }: { mark: string | null; onMark(mark: string): void }) {
  const { locale } = useSiteLocale();
  const { selected, toggle } = useMapState();
  const words = S.map.modules;
  const choice = choiceOf(mark);
  const chosen = markOf(choice);
  const lit = litBy(world.slots, choice);
  const names = new Map([
    ...PLUGINS.map(({ id, name }) => [id, name[locale]] as const),
    [OWN, words.own] as const,
    ...SLOT_GROUPS.flatMap(({ slots }) =>
      slots.map(({ codes, name }) => [codes[0], name[locale]] as const),
    ),
  ]);
  /** A plugin or a slot; its number is how often the choice and it meet. */
  const tile = (id: string, plug = false) => {
    const count = lit.get(id);
    return (
      <button
        type="button"
        className="mo-tile"
        data-choice={id}
        data-lit={count !== undefined ? "" : undefined}
        aria-pressed={id === chosen}
        onClick={() => onMark(id)}
      >
        {plug && (
          <MapIcon
            name={ICONS[id] ?? "puzzle"}
            path={pluginArtOf(`@penguinharness/${id}`)?.glyph || undefined}
          />
        )}
        <span className="mo-name">{names.get(id)}</span>
        {count !== undefined && (
          <span className="mo-count">
            <span aria-hidden="true">{grouped(count)}</span>
            <span className="sr-only">{words.times(count)}</span>
          </span>
        )}
      </button>
    );
  };
  const onLeft = (id: string) => id === chosen || lit.has(id);

  return (
    <>
      <div className="mo-plug">
        <section className="mo-block mo-plugins" aria-labelledby="mo-plugins">
          <h3 id="mo-plugins">{words.plugins}</h3>
          <ul>
            {PLUGINS.map(({ id }) => (
              <li key={id}>{tile(id, true)}</li>
            ))}
          </ul>
        </section>
        <Arrow to="right" className="mo-in" lit={PLUGINS.some(({ id }) => onLeft(id))} />
        <div className="mo-block mo-own">{tile(OWN, true)}</div>
        <Arrow to="right" className="mo-in-own" lit={onLeft(OWN)} />
        <Arrow to="down" className="mo-stacked" lit />
        <button
          type="button"
          className="mo-kernel"
          aria-pressed={selected === KERNEL}
          onClick={() => toggle(KERNEL)}
        >
          <MapIcon name="chip" />
          <b>{words.kernel.name}</b>
          <span>{words.kernel.note}</span>
          <Tree />
          <span className="mo-checks">
            {words.kernel.checks.map((check) => (
              <span key={check}>
                <MapIcon name="check" />
                {check}
              </span>
            ))}
          </span>
        </button>
        <Arrow to="down" className="mo-stacked" lit />
        <div className="mo-slots">
          {SLOT_GROUPS.map(({ id, name, slots }, index) => (
            <Fragment key={id}>
              <Arrow
                to="right"
                className={`mo-g${index}`}
                lit={slots.some(({ codes: [code] }) => code === chosen || lit.has(code))}
              />
              <section
                className="mo-block"
                aria-labelledby={`mo-${id}`}
                data-count={slots.length}
                style={{ "--g": `var(--wt-g${index})` } as CSSProperties}
              >
                <h3 id={`mo-${id}`}>{name[locale]}</h3>
                <ul>
                  {slots.map(({ codes: [code] }) => (
                    <li key={code}>{tile(code)}</li>
                  ))}
                </ul>
              </section>
            </Fragment>
          ))}
        </div>
      </div>
      <p className="mo-about" aria-live="polite">
        <About choice={choice} name={names.get(chosen)!} />
      </p>
    </>
  );
}
