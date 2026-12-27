/**
 * The hot update: the thin layer that stays, and above it the version that is exchanged. The steps
 * beside the drawing bear the numbers of its arrows; one that is chosen or pointed at lights them.
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { UPDATE_STEPS, WAY_BACK, updateStepOf } from "../../../lib/map/update";
import type { UpdateBox, UpdateLine, UpdateStep } from "../../../lib/map/update";
import { S } from "../../../lib/strings";
import { MapIcon } from "../map-icon";
import { useMapState } from "../state";
import { Arrow } from "./arrow";

/** What each box opens: a place on the map. */
const PLACES: Partial<Record<UpdateBox, string>> = {
  push: "engine/update/one-version",
  old: "engine/update/rollback",
  new: "engine/update/modules",
  layer: "engine/update/survives",
};
const STEPS = [...UPDATE_STEPS, WAY_BACK];

export function HotUpdate({
  mark,
  onMark,
}: {
  mark: string | null;
  onMark(mark: string | null): void;
}) {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle } = useMapState();
  const words = S.map.modules;
  const [pointed, setPointed] = useState<string | null>(null);
  const chosen = updateStepOf(mark);
  const shown = updateStepOf(pointed) ?? chosen;

  const badge = (step: UpdateStep) =>
    step === WAY_BACK ? <MapIcon name="undo" /> : UPDATE_STEPS.indexOf(step) + 1;
  /** A step's number in the drawing; the list says the same to a keyboard and a screen reader. */
  const number = (step: UpdateStep) => (
    <button
      type="button"
      tabIndex={-1}
      aria-hidden="true"
      className="mo-number"
      data-way={step === WAY_BACK ? "back" : undefined}
      data-lit={shown === step ? "" : undefined}
      onPointerEnter={() => setPointed(step.id)}
      onPointerLeave={() => setPointed(null)}
      onClick={() => onMark(step === chosen ? null : step.id)}
    >
      {badge(step)}
    </button>
  );
  // From the moment the old version is parked until the new one has started.
  const held = shown?.id === "wait" || shown?.id === "start";
  const arrow = (line: UpdateLine, to: "down" | "up" | "left" | "right") => {
    const step = STEPS.find(({ on }) => on === line);
    return (
      <Arrow
        to={to}
        className={`mo-line-${line.replace(">", "-")}`}
        lit={shown?.lines.includes(line)}
        broken={line === WAY_BACK.on || (line === "requests>old" && held)}
        label={
          line === "requests>old"
            ? held
              ? words.held
              : undefined
            : words.lines[line as keyof typeof words.lines]
        }
      >
        {step && number(step)}
      </Arrow>
    );
  };
  const box = (name: UpdateBox, icon: IconName, title: string, note?: string, body?: ReactNode) => {
    const place = PLACES[name];
    const inner = (
      <>
        <span className="mo-title">
          <MapIcon name={icon} />
          <b>{title}</b>
        </span>
        {note && <small>{note}</small>}
        {body}
      </>
    );
    const look = {
      className: `mo-box mo-${name}`,
      "data-lit": shown?.boxes.includes(name) ? "" : undefined,
    };
    return place && nodes.has(place) ? (
      <button
        type="button"
        {...look}
        aria-pressed={selected === place}
        onClick={() => toggle(place)}
      >
        {inner}
      </button>
    ) : (
      <div {...look}>{inner}</div>
    );
  };
  const chips = (names: readonly string[]) => (
    <span className="mo-chips">
      {names.map((name) => (
        <span key={name}>{name}</span>
      ))}
    </span>
  );

  return (
    <>
      <div className="mo-update">
        <div className="mo-drawing" role="group" aria-label={words.drawing}>
          {box("requests", "appWindow", words.requests.name, words.requests.note)}
          {box("push", "upload", words.push.name, "POST /api/hmr/upgrade")}
          {arrow("requests>old", "down")}
          {arrow("push>new", "down")}
          {box("old", "cube", words.old, undefined, chips(words.parts))}
          <div className="mo-between">
            {arrow("old>new", "right")}
            {arrow("new>old", "left")}
          </div>
          {box("new", "cube", words.new, undefined, chips(words.parts))}
          {arrow("old>layer", "down")}
          {arrow("layer>new", "up")}
          {box("layer", "plug", words.layer.name, words.layer.note, chips(words.layer.keeps))}
        </div>
        <ol className="mo-steps" aria-label={words.steps}>
          {STEPS.map((step) => (
            <li key={step.id} data-way={step === WAY_BACK ? "back" : undefined}>
              <button
                type="button"
                data-choice={step.id}
                data-pointed={pointed === step.id ? "" : undefined}
                aria-pressed={chosen === step}
                onClick={() => onMark(step === chosen ? null : step.id)}
                onPointerEnter={() => setPointed(step.id)}
                onPointerLeave={() => setPointed(null)}
              >
                <span className="mo-number">{badge(step)}</span>
                <b>{step.title[locale]}</b>
                <span>{step.line[locale]}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
      <p className="mo-point">{words.tasks}</p>
    </>
  );
}
