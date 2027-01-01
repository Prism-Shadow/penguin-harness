/**
 * Reads licence plates: a wall of camera pictures, each with the plate the chosen version of the
 * model found and what it read, and beside it how good that version is. The large picture can be
 * changed: another car, another weather, a plate of one's own; the model then reads it right here.
 */
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { look } from "./camera";
import type { Read } from "./camera";
import { LETTERS } from "./glyphs";
import { COUNT, HEIGHT, KINDS, sceneOf, WIDTH } from "./picture";
import type { Kind, Scene } from "./picture";
import { REPORT } from "./report";
import { words } from "./strings";
import type { Words } from "./strings";

export interface CaseProps {
  lang: "zh" | "en";
  dark: boolean;
  /** On the screen: otherwise nothing moves. */
  active: boolean;
  /** Nothing moves until the visitor acts. */
  still: boolean;
  /** The address of a file in `assets/`. */
  asset: (name: string) => string;
  /** The visitor took over. */
  onUse?: () => void;
}

/** It shows itself once: what the first version made of the same pictures, then the second again. */
const LOOK_MS = 1600;
const SHOW_MS = 3200;

interface View {
  kind: Kind;
  text: string;
  reads: Read[];
}
/** A picture of the visitor's own: a scene, and its readings once the model has made them. */
interface Own {
  kind: Kind;
  scene: Scene;
  reads: Read[] | null;
  broken?: boolean;
}

/** As on real plates: no I and no O. */
const plateOf = (typed: string) =>
  [...typed.toUpperCase().replace(/I/g, "1").replace(/O/g, "0")]
    .filter((letter) => LETTERS.includes(letter))
    .slice(0, COUNT)
    .join("");
/** Of seeds the model has neither learned from nor been tested on. */
const anySeed = () => 3_000_000_000 + Math.floor(Math.random() * 1_000_000_000);
const percent = (share: number) => Math.round(share * 1000) / 10;

export function App({ lang, dark, active, still, asset, onUse }: CaseProps) {
  const T = words(lang);
  const [version, setVersion] = useState(1);
  /** Which picture of the report stands where; the first place is the large one. */
  const [order, setOrder] = useState(() => REPORT.wall.map((_, n) => n));
  const [own, setOwn] = useState<Own | null>(null);
  const [typed, setTyped] = useState<string | null>(null);
  const [used, setUsed] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null);

  const first = REPORT.wall[order[0]!]!;
  const view: View = own ? { kind: own.kind, text: own.scene.text, reads: own.reads ?? [] } : first;

  const scene = own?.scene;
  useEffect(() => {
    if (!scene) return;
    return look(canvas.current!, scene, asset, (reads) =>
      setOwn((now) => (now?.scene === scene ? { ...now, reads, broken: !reads } : now)),
    );
    // `asset` gives the same file whenever it is asked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene]);

  const shown = useRef(false);
  useEffect(() => {
    if (!active || still || used || shown.current) return;
    const timers = [
      window.setTimeout(() => setVersion(0), LOOK_MS),
      window.setTimeout(() => {
        shown.current = true;
        setVersion(1);
      }, LOOK_MS + SHOW_MS),
    ];
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      setVersion(1);
    };
  }, [active, still, used]);

  const take = () => {
    if (used) return;
    setUsed(true);
    onUse?.();
  };
  const ask = (kind: Kind, text?: string, seed = own?.scene.seed ?? anySeed()) => {
    const scene = sceneOf(kind, seed);
    setTyped(null);
    setOwn({ kind, scene: text ? { ...scene, text } : scene, reads: null });
  };
  const bring = (place: number) => {
    setTyped(null);
    setOwn(null);
    if (place === 0) return;
    setOrder((now) => {
      const next = [...now];
      [next[0], next[place]] = [next[place]!, next[0]!];
      return next;
    });
  };

  const measured = REPORT.versions[version]!;
  return (
    <div
      className="case-plates"
      data-dark={dark}
      lang={lang === "zh" ? "zh-CN" : "en"}
      onPointerDownCapture={take}
      onKeyDownCapture={take}
    >
      <div className="plates-page">
        <div className="plates-wall" role="group" aria-label={T.wall}>
          <figure className="plates-large">
            {own ? (
              <canvas
                ref={canvas}
                width={WIDTH}
                height={HEIGHT}
                role="img"
                aria-label={T.picture(T.kinds[view.kind], view.text)}
              />
            ) : (
              <img
                src={asset(`${order[0]! + 1}.webp`)}
                alt={T.picture(T.kinds[view.kind], view.text)}
              />
            )}
            <Found read={view.reads[version]} truth={view.text} />
          </figure>
          {order.slice(1).map((n, i) => {
            const each = REPORT.wall[n]!;
            return (
              <button
                key={n}
                type="button"
                className="plates-small"
                aria-label={T.picture(T.kinds[each.kind], each.text)}
                onClick={() => bring(i + 1)}
              >
                <img src={asset(`${n + 1}.webp`)} alt="" />
                <Found read={each.reads[version]} truth={each.text} />
                <span className="plates-kind">{T.kinds[each.kind]}</span>
              </button>
            );
          })}
        </div>

        <Letters words={T} read={view.reads[version]} truth={view.text} broken={own?.broken} />

        <form
          className="plates-ask"
          onSubmit={(event) => {
            event.preventDefault();
            (event.currentTarget.elements[0] as HTMLElement).blur();
          }}
        >
          <label>
            <span>{T.own}</span>
            <input
              value={typed ?? view.text}
              placeholder={T.ownHint}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              enterKeyHint="done"
              maxLength={COUNT + 4}
              onChange={(event) => {
                const text = plateOf(event.target.value);
                if (text.length < COUNT) setTyped(text);
                else if (text === view.text) setTyped(null);
                else ask(view.kind, text, own?.scene.seed ?? first.seed);
              }}
              onBlur={() => setTyped(null)}
            />
          </label>
          <div className="plates-kinds" role="group">
            {KINDS.map((kind) => (
              <button
                key={kind}
                type="button"
                aria-pressed={kind === view.kind}
                onClick={() => kind !== view.kind && ask(kind, view.text)}
              >
                {T.kinds[kind]}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="plates-next"
            onClick={() => ask(view.kind, undefined, anySeed())}
          >
            {T.next}
          </button>
        </form>

        <div className="plates-side">
          <div className="plates-versions" role="group" aria-label={T.version}>
            {REPORT.versions.map((each, n) => (
              <button
                key={each.version}
                type="button"
                aria-pressed={n === version}
                onClick={() => setVersion(n)}
              >
                <b>V{each.version}</b>
                <strong>{percent(each.all[1])}%</strong>
                <span>{T.versions[n]}</span>
              </button>
            ))}
          </div>

          <Panel title={T.accuracy} note={T.tested(REPORT.tested)} className="plates-bars">
            <dl>
              {KINDS.map((kind, k) => (
                <div key={kind}>
                  <dt>{T.kinds[kind]}</dt>
                  <dd>
                    <i style={{ width: `${measured.kinds[k]! * 100}%` }} />
                  </dd>
                  <dd>{percent(measured.kinds[k]!)}%</dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel
            title={T.curve}
            note={T.trained(REPORT.curve.at(-1)![0] * REPORT.batch)}
            className="plates-curve"
          >
            <Curve words={T} version={version} />
          </Panel>

          <Panel title={T.weights} className="plates-size">
            {T.size(...(measured.bytes.map((b) => Math.round(b / 1024)) as [number, number])).map(
              (each, n) => (
                <span key={each} data-chosen={n === 1}>
                  {each}
                </span>
              ),
            )}
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Panel(props: { title: string; note?: string; className: string; children: ReactNode }) {
  return (
    <section className={`plates-panel ${props.className}`}>
      <header>
        <h4>{props.title}</h4>
        {props.note && <p>{props.note}</p>}
      </header>
      {props.children}
    </section>
  );
}

/** What was read, letter for letter; the wrong ones stand out. */
function Text({ read, truth }: { read: Read; truth: string }) {
  return [...read.text].map((letter, i) =>
    letter === truth[i] ? letter : <mark key={i}>{letter}</mark>,
  );
}

/** The plate as the model found it in a picture. */
function Found({ read, truth }: { read: Read | undefined; truth: string }) {
  if (!read) return null;
  const { corners } = read;
  const points = [0, 2, 4, 6].map((c) => `${corners[c]},${corners[c + 1]}`).join(" ");
  const left = Math.min(corners[0]!, corners[6]!);
  const top = Math.min(corners[1]!, corners[3]!);
  return (
    <>
      <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden="true">
        <polygon points={points} />
      </svg>
      <span
        className="plates-tag"
        data-wrong={read.text !== truth}
        style={{ left: `${left * 100}%`, top: `${top * 100}%` }}
      >
        <Text read={read} truth={truth} />
      </span>
    </>
  );
}

/** The large picture's reading: each letter with how sure the model is of it. */
function Letters(props: {
  words: Words;
  read: Read | undefined;
  truth: string;
  broken: boolean | undefined;
}) {
  const { words: T, read, truth } = props;
  const wrong = read ? [...truth].filter((letter, i) => letter !== read.text[i]).length : 0;
  return (
    <div className="plates-read" data-wrong={wrong > 0}>
      <ol>
        {Array.from({ length: COUNT }, (_, i) => (
          <li key={i} data-wrong={!!read && read.text[i] !== truth[i]}>
            <b>{read?.text[i] ?? ""}</b>
            <i style={{ width: `${(read?.sure[i] ?? 0) * 100}%` }} />
            <small>{read ? `${Math.round(read.sure[i]! * 100)}%` : ""}</small>
          </li>
        ))}
      </ol>
      <p aria-live="polite">
        <strong>
          {read ? (wrong ? T.wrong(wrong) : T.right) : props.broken ? T.broken : T.reading}
        </strong>
        {read?.ms !== undefined && <span>{T.took(read.ms)}</span>}
      </p>
    </div>
  );
}

const PLOT = { w: 300, h: 100 };
/** The share of check plates read in full, over the whole training. */
function Curve({ words: T, version }: { words: Words; version: number }) {
  const last = REPORT.curve.at(-1)![0];
  const x = (step: number) => (step / last) * PLOT.w;
  const y = (share: number) => (1 - share) * PLOT.h;
  const change = REPORT.versions[0]!.steps;
  const line = (points: [number, number][]) =>
    points.map(([step, share]) => `${x(step).toFixed(1)},${y(share).toFixed(1)}`).join(" ");
  const parts = [
    [[0, 0] as [number, number], ...REPORT.curve.filter(([step]) => step <= change)],
    REPORT.curve.filter(([step]) => step >= change),
  ];
  const end = parts[version]!.at(-1)!;
  return (
    <div className="plates-plot">
      <span>100%</span>
      <div>
        <svg viewBox={`0 0 ${PLOT.w} ${PLOT.h}`} preserveAspectRatio="none" aria-hidden="true">
          <path d={`M0 0H${PLOT.w}M0 50H${PLOT.w}M0 100H${PLOT.w}`} />
          <path d={`M${x(change)} 0V100`} className="plates-change" />
          {parts.map((points, n) => (
            <polyline key={n} points={line(points)} data-chosen={n === version} />
          ))}
        </svg>
        <i style={{ left: `${(end[0] / last) * 100}%`, top: `${(1 - end[1]) * 100}%` }} />
        <em style={{ left: 0 }}>V1</em>
        <em style={{ left: `${(change / last) * 100}%` }}>V2</em>
      </div>
      <span>0</span>
      <p>
        <span>{T.pictures(0)}</span>
        <span>{T.pictures(last * REPORT.batch)}</span>
      </p>
    </div>
  );
}
