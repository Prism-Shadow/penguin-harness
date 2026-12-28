/**
 * The code's architecture in one picture: bands from the ways in down to the data folder, each
 * using only what lies below it, and the plugins upright at their side with the bands they plug
 * into. A chosen component lights the boxes its own code is in; the choice is in the address
 * (`?mark=`, as in the lists). Pointing at a box marks what it uses, choosing it opens its details.
 */
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import type { CSSProperties, FocusEvent, PointerEvent, ReactNode } from "react";
import { NavigationType, useLocation, useNavigate, useNavigationType } from "react-router";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { AtlasIndex, Text } from "../../../../../docs/map/src/types";
import { readAddress } from "../../../lib/map/address";
import {
  linesByBox,
  markedIn,
  markIn,
  readArchitecture,
  rowsByLayer,
  usesByBox,
} from "../../../lib/map/architecture";
import type { Band, Box } from "../../../lib/map/architecture";
import { loadIndex, world } from "../../../lib/map/data";
import { features, groups, wiring } from "../../../lib/map/drawn";
import { grouped } from "../../../lib/map/wiring";
import { S } from "../../../lib/strings";
import { Arrow } from "../figure";
import { useMapState } from "../state";
import "../figure.css";
import "./architecture.css";

const code = readArchitecture(world.trees);
const featureIds = new Set(features.map(({ id }) => id));
const MMSP = "engine/mmsp";
/** Ways in without a package of their own, and the library each comes through. */
const THROUGH = [
  { id: "entrances/messaging", library: "libraries/messaging", note: "messaging" },
  { id: "entrances/api", library: "libraries/agent-api", note: "api" },
] as const;
/** What the code's own imports do not show: these reach outside the repository. */
const BESIDES = [
  { from: "engine/core", to: MMSP, kind: "uses" as const },
  ...THROUGH.map(({ id, library }) => ({ from: id, to: library, kind: "uses" as const })),
];
const boxes = [
  ...code.entrances,
  ...code.server,
  ...code.libraries,
  ...code.engine,
  ...code.aside,
  ...code.plugins,
];
const drawn = new Set([...boxes.map(({ id }) => id), MMSP, ...THROUGH.map(({ id }) => id)]);
const sizeOf = new Map(boxes.map(({ id, size }) => [id, size ?? 0]));
const nameOf = new Map(boxes.map(({ id, name }) => [id, name]));
const largest = Math.max(...sizeOf.values());

/** The way through the data folder to what an Agent is and what it did, and the server's tables. */
const DATA = [
  "engine/disk/project",
  "engine/disk/agent",
  "engine/disk/agent-state",
  "engine/disk/traces",
  "engine/disk/web-db",
];
/** The box an entry of the data folder lies in, the nearest one above it. */
const dataBoxOf = (id: string) => [id, ...wiring.above(id)].find((at) => DATA.includes(at));
const COLUMNS = 5;
const ROWS = 3;
/** Plugins with less than this are texts, not code: they stand together on the last line. */
const TEXT_ONLY = 100;
/** A box with this share of a component's code is one of its homes, not a place it touches. */
const HOME = 0.2;

interface Light {
  /** Lines of the chosen component's code, by box; null while none is chosen. */
  lines: ReadonlyMap<string, number> | null;
  /** All of them. */
  all: number;
  /** What the box pointed at uses. */
  used: ReadonlySet<string>;
  pointed: string | null;
}
const LightContext = createContext<Light>({
  lines: null,
  all: 0,
  used: new Set(),
  pointed: null,
});

/** What a box looks like in this light, and the lines to write on it. */
function useLight(ids: readonly string[], size: number | undefined) {
  const { lines, all, used, pointed } = useContext(LightContext);
  const own = ids.reduce((sum, id) => sum + (lines?.get(id) ?? 0), 0);
  const lit = ids.some((id) => lines?.has(id));
  return {
    own,
    shown: lit && own > 0 ? own : size,
    state: lines === null ? undefined : !lit ? "away" : own > all * HOME ? "home" : "on",
    used: ids.some((id) => used.has(id)) ? "" : undefined,
    pointed: pointed !== null && ids.includes(pointed) ? "" : undefined,
  };
}

/** A folder of code or of data, or what comes from outside the repository. */
function Tile({
  id,
  name,
  note,
  size,
  span,
  outside,
}: {
  id: string;
  name: string;
  note?: string;
  size?: number;
  /** So many columns, with the words on one line where it is the whole row. */
  span?: number;
  outside?: boolean;
}) {
  const { selected, toggle } = useMapState();
  const light = useLight([id], size);
  const words = S.map.architecture;
  const part = (value: number) => `${(100 * value) / largest}%`;
  return (
    <button
      type="button"
      className="ar-box"
      data-box={id}
      data-state={light.state}
      data-used={light.used}
      data-pointed={light.pointed}
      data-outside={outside ? "" : undefined}
      data-plain={size === undefined ? "" : undefined}
      data-slab={span === COLUMNS ? "" : undefined}
      aria-pressed={selected === id}
      style={span === undefined ? undefined : ({ "--span": span } as CSSProperties)}
      onClick={() => toggle(id)}
    >
      <strong>{name}</strong>
      {light.shown !== undefined && (
        <span className="ar-size">
          {grouped(light.shown)}
          <span className="sr-only">
            {light.own > 0 ? words.linesOf(grouped(size!)) : words.lines}
          </span>
        </span>
      )}
      {note && <span className="ar-note">{note}</span>}
      {size !== undefined && (
        <i className="ar-bar" aria-hidden="true">
          <i style={{ width: part(size) }} />
          <i style={{ width: part(light.own) }} />
        </i>
      )}
    </button>
  );
}

function CodeTile({ box, span }: { box: Box; span?: number }) {
  const { locale } = useSiteLocale();
  return <Tile {...box} note={box.note?.[locale]} span={span} />;
}

function BandOf({ name, children }: { name: Band | "data"; children: ReactNode }) {
  return (
    <section className="ar-band" data-band={name} aria-labelledby={`ar-${name}`}>
      <h3 id={`ar-${name}`}>{S.map.architecture.bands[name]}</h3>
      {children}
    </section>
  );
}

/** A line of the plugins: one, or the texts together. */
function Plugin({
  ids,
  name,
  size,
  open,
}: {
  ids: readonly string[];
  name: string;
  size?: number;
  open: string;
}) {
  const { selected, toggle } = useMapState();
  const light = useLight(ids, size);
  return (
    <li>
      <button
        type="button"
        className="ar-line"
        data-box={ids.length === 1 ? ids[0] : undefined}
        data-state={light.state}
        data-used={light.used}
        data-pointed={light.pointed}
        aria-pressed={selected === open}
        onClick={() => toggle(open)}
      >
        <span>{name}</span>
        {light.shown !== undefined && <span className="ar-size">{grouped(light.shown)}</span>}
      </button>
    </li>
  );
}

/** Where a plugin goes in, level with the band it goes into. */
const PLUGS = [
  { band: "entrances", id: "extensions/anatomy" },
  { band: "server", id: "extensions/anatomy/server-modules" },
  { band: "engine", id: "extensions/anatomy/skills" },
] as const;

function Plugins() {
  const { selected, toggle } = useMapState();
  const words = S.map.architecture;
  const withCode = code.plugins.filter(({ size }) => (size ?? 0) >= TEXT_ONLY);
  const texts = code.plugins.filter(({ size }) => (size ?? 0) < TEXT_ONLY);
  return (
    <section className="ar-plugins" aria-labelledby="ar-plugins">
      <h3 id="ar-plugins">
        <button
          type="button"
          aria-pressed={selected === "extensions"}
          onClick={() => toggle("extensions")}
        >
          {words.plugins}
        </button>
        <span className="ar-size">{code.plugins.length}</span>
      </h3>
      {PLUGS.map(({ band, id }) => (
        <div key={band} className="ar-plug" data-into={band}>
          <Arrow to="left" />
          <button type="button" aria-pressed={selected === id} onClick={() => toggle(id)}>
            {words.plugs[band]}
            {/* An arrow says it where there is room for one. */}
            <span className="ar-into" aria-hidden="true">
              {words.into(words.bands[band])}
            </span>
            <span className="sr-only">{words.into(words.bands[band])}</span>
          </button>
        </div>
      ))}
      <ul>
        {withCode.map(({ id, name, size }) => (
          <Plugin key={id} ids={[id]} open={id} name={name} size={size} />
        ))}
        <Plugin
          ids={texts.map(({ id }) => id)}
          open="extensions/plugins"
          name={words.texts(texts.length)}
        />
      </ul>
    </section>
  );
}

/** The components, in their groups: a row of names, and on a phone a list to choose from. */
function Choose({
  chosen,
  onChoose,
}: {
  chosen: string | null;
  onChoose(id: string | null): void;
}) {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const words = S.map.architecture;
  const title = (id: string) => nodes.get(id)?.title[locale] ?? id;
  return (
    <>
      <div className="ar-choose" role="group" aria-label={words.component}>
        {groups.map((group) => (
          <div key={group.id} role="group" aria-label={title(group.id)}>
            {group.features.map(({ id }) => (
              <button
                key={id}
                type="button"
                data-mark={id}
                aria-pressed={id === chosen}
                onClick={() => onChoose(id === chosen ? null : id)}
              >
                {title(id)}
              </button>
            ))}
          </div>
        ))}
      </div>
      <select
        className="ar-select"
        aria-label={words.component}
        value={chosen ?? ""}
        onChange={(event) => onChoose(event.target.value || null)}
      >
        <option value="">{words.all}</option>
        {groups.map((group) => (
          <optgroup key={group.id} label={title(group.id)}>
            {group.features.map(({ id }) => (
              <option key={id} value={id}>
                {title(id)}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </>
  );
}

/** Which component is chosen, and the way to choose another. */
function useChoice(): [string | null, (id: string | null) => void] {
  const location = useLocation();
  const navigate = useNavigate();
  const arrival = useNavigationType();
  const [kept, setKept] = useState<string | null>(null);
  const marked = markedIn(location.search, featureIds);
  const { tree } = readAddress(location.pathname, location.search);
  // Opening a box, or closing it, keeps the choice; letting go of it, Back and a list do not.
  const forgets =
    location.state?.unmarked === true ||
    tree !== null ||
    (location.pathname.replace(/\/$/, "").endsWith("/map") && arrival === NavigationType.Pop);
  const chosen = marked ?? (forgets ? null : kept);
  if (chosen !== kept) setKept(chosen);
  const choose = (id: string | null) =>
    void navigate(markIn(location.search, id), { state: { still: true, unmarked: id === null } });
  return [chosen, choose];
}

export function ArchitectureDiagram() {
  const { locale } = useSiteLocale();
  const { nodes } = useMapState();
  const words = S.map.architecture;
  const [chosen, choose] = useChoice();

  const [index, setIndex] = useState<AtlasIndex | null>(null);
  useEffect(() => {
    let gone = false;
    loadIndex().then(
      (loaded) => !gone && setIndex(loaded),
      () => undefined,
    );
    return () => {
      gone = true;
    };
  }, []);
  const rows = useMemo(() => {
    const layers = new Map(index?.nodes.map(({ id, layer }) => [id, layer ?? 0]));
    // Until the layers are there the rows only hold the room.
    const each = Math.ceil(code.libraries.length / ROWS);
    return index
      ? rowsByLayer(code.libraries, (id) => layers.get(id) ?? 0, ROWS)
      : Array.from({ length: ROWS }, (_, row) =>
          code.libraries.slice(row * each, (row + 1) * each),
        );
  }, [index]);
  const uses = useMemo(() => usesByBox([...(index?.edges ?? []), ...BESIDES], drawn), [index]);

  const [pointed, setPointed] = useState<string | null>(null);
  const point = (event: PointerEvent | FocusEvent) => {
    const target = event.target as Element;
    // A tap opens a box and points at nothing.
    if ("pointerType" in event ? event.pointerType === "touch" : !target.matches(":focus-visible"))
      return;
    const on = target.closest<HTMLElement>("[data-box]");
    setPointed(on?.dataset.box ?? null);
  };
  const light = useMemo((): Light => {
    let lines: Map<string, number> | null = null;
    if (chosen !== null) {
      lines = linesByBox(world.footprints[chosen]?.code ?? [], code.folders);
      // A way in is part of the component that most of its library is for.
      for (const { id, library } of THROUGH)
        if ((lines.get(library) ?? 0) * 2 > sizeOf.get(library)!) lines.set(id, 0);
      for (const entry of world.footprints[chosen]?.data ?? []) {
        const box = dataBoxOf(entry);
        if (box !== undefined) lines.set(box, 0);
      }
    }
    const all = chosen === null ? 0 : (world.footprints[chosen]?.lines ?? 0);
    return { lines, all, pointed, used: (pointed !== null && uses.get(pointed)) || new Set() };
  }, [chosen, pointed, uses]);

  const text = (one: Text | undefined) => one?.[locale];
  const [core, ...rest] = code.engine;
  const own = chosen === null ? undefined : world.footprints[chosen];
  const usedBy = [...uses.values()].filter((used) => pointed !== null && used.has(pointed)).length;
  const named = pointed === null ? undefined : nameOf.get(pointed);
  const count = light.lines ? [...light.lines.values()].filter((lines) => lines > 0).length : 0;
  return (
    <LightContext.Provider value={light}>
      <div className="ar" onPointerOver={point} onPointerLeave={() => setPointed(null)}>
        <p className="ar-lead" aria-live="polite">
          {chosen !== null && own
            ? words.made(nodes.get(chosen)?.title[locale] ?? chosen, grouped(own.lines), count)
            : words.choose}
        </p>
        <Choose chosen={chosen} onChoose={choose} />
        <div className="ar-picture" onFocus={point} onBlur={() => setPointed(null)}>
          <Arrow to="down" className="ar-down" />
          <BandOf name="entrances">
            <div className="ar-row">
              {code.entrances.map((box) => (
                <CodeTile key={box.id} box={box} />
              ))}
              {THROUGH.map(({ id, note }) => (
                <Tile
                  key={id}
                  id={id}
                  name={text(nodes.get(id)?.title) ?? id}
                  note={words.notes[note]}
                  outside
                />
              ))}
            </div>
          </BandOf>
          <BandOf name="server">
            <div className="ar-row">
              {code.server.map((box) => (
                <CodeTile key={box.id} box={box} span={COLUMNS} />
              ))}
            </div>
          </BandOf>
          <BandOf name="libraries">
            <ol className="ar-layers" data-ready={index ? "" : undefined}>
              {rows.map((row, at) => (
                <li key={at}>
                  <span>{words.rows[at]}</span>
                  <div className="ar-row">
                    {row.map((box) => (
                      <CodeTile key={box.id} box={box} />
                    ))}
                  </div>
                </li>
              ))}
            </ol>
          </BandOf>
          <BandOf name="engine">
            <div className="ar-row">
              {core && <CodeTile box={core} span={2} />}
              {rest.map((box) => (
                <CodeTile key={box.id} box={box} />
              ))}
              <Tile id={MMSP} name="MMSP" note={words.notes.mmsp} outside />
            </div>
          </BandOf>
          <BandOf name="data">
            <div className="ar-row">
              {DATA.flatMap((id) => wiring.entries.get(id) ?? []).map(({ id, name, note }) => (
                <Tile key={id} id={id} name={name} note={text(note)} />
              ))}
            </div>
          </BandOf>
          <Plugins />
        </div>
        <div className="ar-foot">
          <h3 id="ar-aside">{words.aside}</h3>
          <ul aria-labelledby="ar-aside">
            {code.aside.map(({ id, name, size }) => (
              <Plugin key={id} ids={[id]} open={id} name={name} size={size} />
            ))}
          </ul>
          {/* What is pointed at is for the eye; the details of a box say the same in words. */}
          <p aria-hidden={named !== undefined || undefined}>
            {named === undefined ? words.legend : words.uses(named, light.used.size, usedBy)}
          </p>
        </div>
      </div>
    </LightContext.Provider>
  );
}
