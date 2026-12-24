/**
 * The heart of the Harness Map: the features in the middle, the four trees of the product round
 * them, and a line from every tree entry to the features it is made for. The lines are measured
 * from the page, so that each ends where its entry stands.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import { branches, features, groups, openFirst, wiring } from "../../../lib/map/drawn";
import { linesOf, litBy } from "../../../lib/map/wiring";
import type { Focus, TreeId } from "../../../lib/map/wiring";
import { useMapState } from "../state";
import { gapFor, measure } from "./lines";
import type { Line } from "./lines";
import { TreeView } from "./tree";
import "./trees.css";

/** Which trees stand where. `null` is the features. */
type Form = "wide" | "sides" | "stacked";
const COLUMNS: Record<Form, (readonly TreeId[] | null)[]> = {
  // Columns of about the same height; the lines to the far one pass between the near two.
  wide: [["repo"], null, ["cli", "data"], ["skills"]],
  sides: [["repo", "data"], null, ["cli", "skills"]],
  stacked: [null, ["cli", "repo", "data", "skills"]],
};
/** The height of a line, as trees.css has it. */
const ROW = 17;

/** As high as the trees at rest: opening a folder moves no feature. */
const heightAt = (form: Form): number | undefined => {
  if (form === "stacked") return undefined;
  const gap = form === "wide" ? gapFor(wiring.lines(openFirst), wiring, "skills") : ROW;
  const heights = COLUMNS[form].map((column) =>
    (column ?? [])
      .map(
        (id) =>
          linesOf(
            branches.find((branch) => branch.id === id)!,
            openFirst,
          ) * ROW,
      )
      .reduce((sum, height, index) => sum + height + (index > 0 ? gap : 0), 0),
  );
  return Math.max(...heights);
};

const formAt = (width: number): Form =>
  width >= 1520 ? "wide" : width >= 760 ? "sides" : "stacked";

const groupOf = new Map(features.map(({ id, group }) => [id, group]));

const colour = (feature: string | undefined) =>
  ({ "--g": `var(--wt-g${groupOf.get(feature ?? "") ?? 0})` }) as CSSProperties;

/** What the pointer or the keyboard is on: a feature, an entry, a line, or a tree's list. */
function focusAt(target: EventTarget): Focus {
  const on = target as Element;
  const list = on.closest<HTMLElement>("[data-list]")?.dataset.list;
  if (list) return { unserved: list as TreeId };
  const line = on.closest<SVGElement>("[data-line-feature]")?.dataset;
  if (line) return { line: { feature: line.lineFeature!, entry: line.lineEntry! } };
  const entry = on.closest<HTMLElement>("[data-entry]")?.dataset.entry;
  if (entry) return { entry };
  const feature = on.closest<HTMLElement>("[data-feature]")?.dataset.feature;
  return feature ? { feature } : null;
}

const same = (a: Focus, b: Focus) => JSON.stringify(a) === JSON.stringify(b);

export function Trees() {
  const { locale } = useSiteLocale();
  const { nodes, selected, toggle, marks } = useMapState();
  const root = useRef<HTMLDivElement>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [opened, setOpened] = useState<ReadonlySet<string>>(openFirst);
  const [pointed, setPointed] = useState<Focus>(null);
  /** A tree's list of what serves no feature, held by a click, for fingers. */
  const [held, setHeld] = useState<TreeId | null>(null);
  const [stops, setStops] = useState<Partial<Record<TreeId | "features", string>>>({});

  // ---- what is chosen, or what holds it --------------------------------------------------------
  const chosen = useMemo((): Focus => {
    for (let at = selected; at !== null; at = nodes.get(at)?.parent ?? null) {
      if (groupOf.has(at)) return { feature: at };
      if (wiring.entries.has(at)) return { entry: at };
    }
    return null;
  }, [selected, nodes]);
  const chosenEntry = chosen && "entry" in chosen ? chosen.entry : null;
  const chosenFeature = chosen && "feature" in chosen ? chosen.feature : null;
  // What is chosen or asked for is never behind a fold.
  const open = useMemo(() => {
    const asked = held ? branches.find(({ id }) => id === held)!.unserved : [];
    const above = [chosenEntry ?? [], asked].flat().flatMap((id) => [...wiring.above(id)]);
    return above.every((id) => opened.has(id)) ? opened : new Set([...opened, ...above]);
  }, [opened, chosenEntry, held]);
  const onOpen = useCallback(
    (id: string, now: boolean) =>
      setOpened((before) => {
        const next = new Set(before);
        if (now) next.add(id);
        else next.delete(id);
        return next;
      }),
    [],
  );

  const focus = pointed ?? (held ? { unserved: held } : chosen);
  const lit = useMemo(() => litBy(focus, wiring, open), [focus, open]);
  const wires = useMemo(() => wiring.lines(open), [open]);

  // ---- the lines -------------------------------------------------------------------------------
  useLayoutEffect(() => {
    const box = root.current!;
    const observer = new ResizeObserver(() => setForm(formAt(box.clientWidth)));
    setForm(formAt(box.clientWidth));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (form === null) return;
    if (form === "stacked") return setLines([]);
    const box = root.current!;
    const columns = COLUMNS[form];
    const middle = columns.indexOf(null);
    const sideOf = (tree: TreeId) => {
      const at = columns.findIndex((column) => column?.includes(tree));
      return at < middle ? "left" : at === middle + 1 ? "right" : "far";
    };
    const draw = () => setLines(measure(box, wires, wiring, sideOf));
    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(box);
    void document.fonts.ready.then(draw);
    return () => observer.disconnect();
  }, [form, wires, locale, marks]);

  // ---- pointing --------------------------------------------------------------------------------
  const point = (next: Focus) => setPointed((before) => (same(before, next) ? before : next));
  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType !== "touch") point(focusAt(event.target));
  };
  const onFocus = (event: FocusEvent) => {
    const at = focusAt(event.target);
    if (at && "entry" in at)
      setStops((before) => ({ ...before, [wiring.treeOf.get(at.entry)!]: at.entry }));
    if (at && "feature" in at) setStops((before) => ({ ...before, features: at.feature }));
    if (event.target.matches(":focus-visible")) point(at);
  };
  useEffect(() => setHeld(null), [selected]);
  const onClick = (event: React.MouseEvent) => {
    const at = focusAt(event.target);
    if (at && "unserved" in at) setHeld(held === at.unserved ? null : at.unserved);
    else if (held) setHeld(null);
  };

  // ---- the features ----------------------------------------------------------------------------
  const onFeatureKey = (event: KeyboardEvent<HTMLElement>) => {
    const names = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-name]")];
    const at = names.indexOf(event.target as HTMLElement);
    const to =
      event.key === "ArrowDown"
        ? at + 1
        : event.key === "ArrowUp"
          ? at - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? names.length - 1
              : null;
    if (to === null) return;
    names[to]?.focus();
    event.preventDefault();
  };
  const middle = (
    <section
      key="features"
      className="wt-features"
      aria-label={S.map.trees.features}
      style={{ height: heightAt(form ?? "sides") }}
      onKeyDown={onFeatureKey}
    >
      {groups.map((group, index) => (
        <div
          key={group.id}
          role="group"
          aria-label={nodes.get(group.id)?.title[locale]}
          style={{ "--g": `var(--wt-g${index})` } as CSSProperties}
        >
          <h3 aria-hidden="true">{nodes.get(group.id)?.title[locale]}</h3>
          <ul>
            {group.features.map(({ id }) => {
              const node = nodes.get(id)!;
              const mark = marks?.get(id);
              return (
                <li
                  key={id}
                  data-feature={id}
                  data-state={lit === null ? undefined : lit.features.has(id) ? "near" : "away"}
                >
                  <button
                    type="button"
                    data-name=""
                    aria-pressed={id === chosenFeature}
                    tabIndex={(stops.features ?? features[0]!.id) === id ? 0 : -1}
                    onClick={() => toggle(id)}
                  >
                    {node.title[locale]}
                    {mark !== undefined && <span className="map-mark">{mark}</span>}
                  </button>
                  <p>{node.line[locale].replace(/[。.]$/, "")}</p>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </section>
  );

  const tree = (id: TreeId): ReactNode => (
    <TreeView
      key={id}
      branch={branches.find((branch) => branch.id === id)!}
      open={open}
      openFirst={openFirst}
      onOpen={onOpen}
      lit={lit}
      own={focus && "entry" in focus ? focus.entry : null}
      chosen={chosenEntry}
      onChoose={toggle}
      stop={stops[id] ?? null}
      marks={marks}
      locale={locale}
    />
  );
  const strong = ({ feature, entry, cable }: Line) =>
    lit !== null && (cable ?? [{ feature, entry }]).some((wire) => lit.line(wire));
  const shape = form ?? "sides";
  return (
    <div
      ref={root}
      className="wt"
      data-form={shape}
      data-focus={lit === null ? undefined : ""}
      // Marked entries take the colour of the feature they are marked for.
      style={
        focus && ("feature" in focus || "line" in focus)
          ? colour("feature" in focus ? focus.feature : focus.line.feature)
          : undefined
      }
      onPointerOver={onPointerOver}
      onPointerLeave={() => point(null)}
      onFocus={onFocus}
      onBlur={() => point(null)}
      onClick={onClick}
    >
      {lines.length > 0 && (
        <svg className="wt-lines" aria-hidden="true">
          {lines.map((line) => {
            const { feature, entry, path, cable } = line;
            const key = `${cable ? "cable" : entry} ${feature}`;
            return (
              <g
                key={key}
                style={colour(feature)}
                data-state={lit === null ? undefined : strong(line) ? "near" : "away"}
              >
                <path
                  d={path}
                  data-wire={cable ? undefined : `${feature} ${entry}`}
                  data-shared={cable ? feature : undefined}
                  className="wt-line"
                />
                {!cable && (
                  <path
                    d={path}
                    className="wt-touch"
                    data-line-feature={feature}
                    data-line-entry={entry}
                  />
                )}
              </g>
            );
          })}
        </svg>
      )}
      {COLUMNS[shape].map((column) =>
        column === null ? (
          middle
        ) : (
          <div key={column.join()} className="wt-column">
            {column.map((id, index) => [
              index > 0 && (
                <div
                  key={`${id}-gap`}
                  data-cable={shape === "wide" ? "" : undefined}
                  className="wt-gap"
                  style={shape === "wide" ? { height: gapFor(wires, wiring, "skills") } : undefined}
                />
              ),
              tree(id),
            ])}
          </div>
        ),
      )}
    </div>
  );
}

/** What the lines, the greys and the bars stand for, in one line. */
export function TreesLegend() {
  const words = S.map.trees.legend;
  return (
    <p className="wt-legend">
      <span>
        {groups.map((group, index) => (
          <i key={group.id} data-line="" style={{ background: `var(--wt-g${index})` }} />
        ))}
        {words.lines}
      </span>
      <span>
        <b data-base="">{words.greyName}</b> {words.grey}
      </span>
      <span>
        <b data-unserved="">{words.dashedName}</b> {words.dashed}
      </span>
      <span>
        <i data-bar="" />
        {words.bar}
      </span>
      <span>{words.limit}</span>
    </p>
  );
}
