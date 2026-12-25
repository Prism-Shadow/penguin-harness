/**
 * One tree of the product beside its features, and a line from every feature to the entries made
 * for it. The lines are measured from the page, so that each ends where its entry stands.
 */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, FocusEvent, KeyboardEvent, PointerEvent } from "react";
import type { SiteLocale } from "@prismshadow/penguin-ui/site";
import { S } from "../../../lib/strings";
import type { NodeIndex } from "../../../lib/map/data";
import { branches, features, groups, openFirst, TREE_OF, wiring } from "../../../lib/map/drawn";
import type { TreeTab } from "../../../lib/map/drawn";
import { litBy } from "../../../lib/map/wiring";
import type { Focus } from "../../../lib/map/wiring";
import { measure } from "./lines";
import type { Line } from "./lines";
import { TreeView } from "./tree";

export const groupOf = new Map(features.map(({ id, group }) => [id, group]));

const colour = (feature: string | undefined) =>
  ({ "--g": `var(--wt-g${groupOf.get(feature ?? "") ?? 0})` }) as CSSProperties;

/** What the pointer or the keyboard is on: a feature, an entry or a line. */
function focusAt(target: EventTarget): Focus {
  const on = target as Element;
  const line = on.closest<SVGElement>("[data-line-feature]")?.dataset;
  if (line) return { line: { feature: line.lineFeature!, entry: line.lineEntry! } };
  const entry = on.closest<HTMLElement>("[data-entry]")?.dataset.entry;
  if (entry) return { entry };
  const feature = on.closest<HTMLElement>("[data-feature]")?.dataset.feature;
  return feature ? { feature } : null;
}

const same = (a: Focus, b: Focus) => JSON.stringify(a) === JSON.stringify(b);

/** Up and down a list of names, and to its ends. */
function moveIn(event: KeyboardEvent<HTMLElement>) {
  const names = [...event.currentTarget.querySelectorAll<HTMLElement>("button")];
  const at = names.indexOf(event.target as HTMLElement);
  const moves: Record<string, number> = {
    ArrowDown: at + 1,
    ArrowUp: at - 1,
    Home: 0,
    End: names.length - 1,
  };
  if (!(event.key in moves)) return;
  names[moves[event.key]!]?.focus();
  event.preventDefault();
}

export interface WiredTreeProps {
  tab: TreeTab;
  nodes: NodeIndex;
  locale: SiteLocale;
  /** What the address marks. */
  chosen: Focus;
  /** Marks a feature, or nothing. */
  onMark(feature: string | null): void;
  onEntry(id: string): void;
  /** What the reader opened or closed, in every tree. */
  opened: ReadonlySet<string>;
  onOpen(id: string, open: boolean): void;
}

export function WiredTree(props: WiredTreeProps) {
  const { tab, nodes, locale, chosen, onMark, onEntry, opened, onOpen } = props;
  const words = S.map.structure;
  const tree = TREE_OF[tab];
  const branch = branches.find(({ id }) => id === tree)!;
  const root = useRef<HTMLDivElement>(null);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [pointed, setPointed] = useState<Focus>(null);
  const [stops, setStops] = useState<{ feature?: string; entry?: string }>({});

  const chosenEntry = chosen && "entry" in chosen ? chosen.entry : null;
  const chosenFeature = chosen && "feature" in chosen ? chosen.feature : null;
  // What is chosen or asked for is never behind a fold.
  const open = useMemo(() => {
    const asked = chosen && "unserved" in chosen ? branch.unserved : [chosenEntry ?? []].flat();
    const above = asked.flatMap((id) => [...wiring.above(id)]);
    return above.every((id) => opened.has(id)) ? opened : new Set([...opened, ...above]);
  }, [opened, chosen, chosenEntry, branch]);
  const focus = pointed ?? chosen;
  const lit = useMemo(() => litBy(focus, wiring, open), [focus, open]);
  const wires = useMemo(
    () => wiring.lines(open).filter(({ entry }) => wiring.treeOf.get(entry) === tree),
    [open, tree],
  );
  const counts = useMemo(
    () => new Map(features.map(({ id }) => [id, wiring.countOf(id, tree)])),
    [tree],
  );

  const draw = useCallback(() => setLines(measure(root.current!, wires)), [wires]);
  useLayoutEffect(() => {
    draw();
    const box = root.current!;
    const observer = new ResizeObserver(draw);
    observer.observe(box);
    void document.fonts.ready.then(draw);
    // The list of features stays in sight beside a long tree: its lines move with it.
    const list = box.querySelector<HTMLElement>(".st-features")!;
    let at = list.offsetTop;
    const onScroll = () => {
      if (list.offsetTop === at) return;
      at = list.offsetTop;
      draw();
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", onScroll);
    };
  }, [draw, locale, nodes]);

  const point = (next: Focus) => setPointed((before) => (same(before, next) ? before : next));
  const onPointerOver = (event: PointerEvent) => {
    if (event.pointerType !== "touch") point(focusAt(event.target));
  };
  const onFocus = (event: FocusEvent) => {
    const at = focusAt(event.target);
    if (at) setStops((before) => ({ ...before, ...at }));
    if (event.target.matches(":focus-visible")) point(at);
  };

  const titleOf = (id: string) => nodes.get(id)?.title[locale] ?? id;
  const strong = (line: Line) => lit !== null && lit.line(line);
  return (
    <div
      ref={root}
      className="st-wired"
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
    >
      <svg className="st-lines" aria-hidden="true">
        {lines.map((line) => {
          const { feature, entry, path, end } = line;
          return (
            <g
              key={`${entry} ${feature}`}
              style={colour(feature)}
              data-state={lit === null ? undefined : strong(line) ? "near" : "away"}
            >
              <path d={path} data-wire={`${feature} ${entry}`} className="st-line" />
              <circle cx={end.x} cy={end.y} r="2.5" />
              <path
                d={path}
                className="st-touch"
                data-line-feature={feature}
                data-line-entry={entry}
              />
            </g>
          );
        })}
      </svg>
      <label className="st-pick">
        {words.pick}
        <select
          value={chosenFeature ?? ""}
          onChange={({ target }) => onMark(target.value === "" ? null : target.value)}
        >
          <option value="">{words.pickAll}</option>
          {groups.map((group) => (
            <optgroup key={group.id} label={titleOf(group.id)}>
              {group.features.map(({ id }) => (
                <option key={id} value={id}>
                  {titleOf(id)}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <section className="st-features" aria-label={words.features} onKeyDown={moveIn}>
        <div className="st-top">
          <h3>{words.features}</h3>
          <span>{words.parts[tab]}</span>
        </div>
        {groups.map((group, index) => (
          <div
            key={group.id}
            role="group"
            aria-label={titleOf(group.id)}
            style={{ "--g": `var(--wt-g${index})` } as CSSProperties}
          >
            <h4 aria-hidden="true">{titleOf(group.id)}</h4>
            <ul>
              {group.features.map(({ id }) => {
                const count = counts.get(id)!;
                return (
                  <li
                    key={id}
                    data-feature={id}
                    data-state={lit === null ? undefined : lit.features.has(id) ? "near" : "away"}
                    data-none={count === 0 ? "" : undefined}
                  >
                    <button
                      type="button"
                      aria-pressed={id === chosenFeature}
                      tabIndex={(stops.feature ?? features[0]!.id) === id ? 0 : -1}
                      onClick={() => onMark(id === chosenFeature ? null : id)}
                    >
                      <span>{titleOf(id)}</span>
                      <span>{count}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </section>
      <TreeView
        tab={tab}
        branch={branch}
        open={open}
        openFirst={openFirst}
        onOpen={onOpen}
        lit={lit}
        own={focus && "entry" in focus ? focus.entry : null}
        chosen={chosenEntry}
        onChoose={onEntry}
        stop={stops.entry && wiring.treeOf.get(stops.entry) === tree ? stops.entry : null}
        locale={locale}
      />
    </div>
  );
}
