/**
 * The RSI Loop, told by one run of the real app: the first version answers a customer wrongly,
 * the evaluation fails, the rule is corrected, the retest passes, and only then the app becomes
 * v2. The panels stand on a ring on the floor; the scroll, which stays the browser's own, takes
 * the run round it and each panel to the front.
 *
 * Every word is in the page from the start, in the row under the ring. Without room for the ring
 * the steps stand one under the other, each with its panel, finished; under reduced motion the
 * ring stands still at the retest.
 */
import { useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import { useSiteLocale, useSiteTheme } from "@prismshadow/penguin-ui/site";
import { EvolveIcon, ExploreIcon } from "../../components/icons";
import { FocusHeading } from "../../lib/flight";
import { onScrollFrame } from "../../lib/flight/ticker";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { cameraTransform, clamp, LENS, project } from "../../lib/space";
import type { Camera, Point } from "../../lib/space";
import { S } from "../../lib/strings";
import { useMedia } from "../../lib/use-media";
import { picture } from "./pictures";
import type { PictureName } from "./pictures";
import { depthOf, onRing, runAt, STATIONS } from "./ring";
import type { Station } from "./ring";
import { openSpaceStrings } from "./strings";
import "./open-space.css";

type Box = readonly [x: number, y: number, width: number, height: number];

/** A panel as it was photographed: its size, how large it stands, and what happens in it. */
interface Panel {
  picture: PictureName;
  height: number;
  zoom: number;
  /** Patches over what comes while the run rests here, at `at` of the rest. */
  covers: readonly { box: Box; at: number; on?: "stripe" | "code" }[];
  /** The line drawn round the finding, once it is there. */
  marks: readonly { box: Box; at: number; tone: "failed" | "passed" }[];
  /** A second picture that takes the first one's place at `at`. */
  then?: { picture: PictureName; at: number };
  /** What stands here once the run has come round. */
  next?: PictureName;
}

const WIDTH = 480;

function panels(locale: "zh" | "en"): Record<Station, Panel> {
  const zh = locale === "zh";
  // The English finding takes two lines, and its table starts lower and has narrower columns.
  const first = zh ? 87 : 114;
  const verdict = zh ? 306 : 364;
  const [v1, v2] = zh ? [247, 363] : [305, 379];
  const diff = zh ? 126 : 153;
  return {
    try: { picture: "first", height: 372, zoom: 1.06, covers: [], marks: [], next: "upgrade" },
    score: {
      picture: "score",
      height: zh ? 214 : 240,
      zoom: 1.34,
      covers: [0, 1, 2].map((i) => ({
        box: [verdict, first + 1 + i * 37, 86, 34] as const,
        at: 0.12 + i * 0.12,
        ...(i === 1 ? { on: "stripe" as const } : {}),
      })),
      marks: [{ box: [verdict + 1, first + 4, zh ? 59 : 37, 29], at: 0.5, tone: "failed" }],
    },
    improve: {
      picture: "improve",
      height: zh ? 238 : 262,
      zoom: 1.34,
      covers: [0, 1, 2].map((i) => ({
        box: [34, diff - 3 + i * 21, 408, 20] as const,
        at: 0.12 + i * 0.16,
        on: "code" as const,
      })),
      marks: [],
    },
    retest: {
      picture: "retest",
      height: 212,
      zoom: 1.34,
      covers: [
        ...[0, 1, 2].map((i) => ({
          box: [v2, 88 + i * 37, 80, 34] as const,
          at: 0.12 + i * 0.12,
          ...(i === 1 ? { on: "stripe" as const } : {}),
        })),
        { box: [16, 8, 440, 34] as const, at: 0.52 },
      ],
      marks: [
        { box: [v1 + 1, 91, zh ? 59 : 37, 29], at: 0, tone: "failed" },
        { box: [v2 + 1, 91, 45, 29], at: 0.42, tone: "passed" },
      ],
    },
    better: {
      picture: "first",
      height: 372,
      zoom: 1.06,
      covers: [],
      marks: [],
      then: { picture: "upgrade", at: 0.3 },
    },
  };
}

/** Room for heading, ring and row under the navigation bar. */
const ROOM = "(min-width: 1024px) and (min-height: 700px)";
const NAV = 57;
/** How high over the floor the panels stand, px. */
const LIFT = 34;
const RADIUS = 660;
/** The eye stands above the stage, px from its top, and looks down on the ring. */
const EYE = -60;

function PanelFace({ panel, rest, round }: { panel: Panel; rest: number; round?: boolean }) {
  const { locale } = useSiteLocale();
  const { dark } = useSiteTheme();
  const url = (name: PictureName) => `url(${picture(name, locale, dark)})`;
  const place = ([left, top, width, height]: Box): CSSProperties => ({ left, top, width, height });
  return (
    <div className="ring-face" style={{ width: WIDTH, height: panel.height }}>
      <div className="ring-shot" style={{ backgroundImage: url(panel.picture) }} />
      {panel.then && (
        <div
          className="ring-shot ring-then"
          data-here={rest >= panel.then.at}
          style={{ backgroundImage: url(panel.then.picture) }}
        />
      )}
      {panel.next && (
        <div
          className="ring-shot ring-then"
          data-here={round === true}
          style={{ backgroundImage: url(panel.next) }}
        />
      )}
      {panel.covers.map(({ box, at, on }) => (
        <i
          key={box.join()}
          className="ring-cover"
          data-gone={rest >= at}
          data-on={on}
          style={place(box)}
        />
      ))}
      {panel.marks.map(({ box, at, tone }) => (
        <i
          key={box.join()}
          className="ring-mark"
          data-here={rest >= at}
          data-tone={tone}
          style={place(box)}
        />
      ))}
    </div>
  );
}

function Ring({ reduced, onStation }: { reduced: boolean; onStation: (at: number) => void }) {
  const { locale } = useSiteLocale();
  const box = useRef<HTMLDivElement>(null);
  const [{ station, rest, round }, setNow] = useState({ station: 0, rest: 0, round: false });
  const all = panels(locale);

  useLayoutEffect(() => {
    const stage = box.current;
    const track = stage?.closest<HTMLElement>(".ring-scroll");
    if (!stage || !track) return;
    const camera = stage.querySelector<HTMLElement>(".space-camera")!;
    const sheets = [...stage.querySelectorAll<HTMLElement>(".ring-panel")];
    const floor = stage.querySelector<SVGPathElement>(".ring-floor")!;
    const posts = stage.querySelector<SVGPathElement>(".ring-posts")!;
    const done = stage.querySelector<SVGPathElement>(".ring-done")!;
    const run = stage.querySelector<SVGGElement>(".ring-run")!;
    let last = "";
    return onScrollFrame(() => {
      const { top, height } = track.getBoundingClientRect();
      const view = window.innerHeight - NAV;
      const progress = reduced ? 0.76 : clamp((NAV - top) / Math.max(1, height - view));
      const [width, tall] = [stage.clientWidth, stage.clientHeight];
      const key = `${progress.toFixed(5)} ${width} ${tall}`;
      if (key === last) return false;
      last = key;
      const { run: gone, at, rest } = runAt(progress);
      const scale = Math.min(1, width / 1360, tall / 560);
      const eye = { x: width / 2, y: EYE };
      const view3d: Camera = {
        x: width / 2,
        y: tall - 44,
        z: 0,
        pitch: -4,
        yaw: -4,
        scale,
        pivot: { x: 0, y: 0, z: 0 },
      };
      camera.style.transform = cameraTransform(view3d);
      sheets.forEach((sheet, i) => {
        const { x, z } = onRing(i, at, RADIUS);
        const depth = depthOf(i, at);
        sheet.style.transform = `translate3d(${x.toFixed(2)}px,${-LIFT}px,${z.toFixed(2)}px)`;
        sheet.style.setProperty("--fog", (depth ** 0.7 * 0.82).toFixed(3));
        sheet.style.zIndex = String(Math.round((1 - depth) * 100));
      });
      const seen = (point: Point) => {
        const p = project(view3d, eye, point);
        return `${p.x.toFixed(1)} ${p.y.toFixed(1)}`;
      };
      const arc = (from: number, to: number) => {
        const steps = Math.max(2, Math.ceil(Math.abs(to - from) * 18));
        return `M${Array.from({ length: steps + 1 }, (_, i) => seen(onRing(from + ((to - from) * i) / steps, at, RADIUS))).join("L")}`;
      };
      floor.setAttribute("d", `${arc(0, STATIONS.length)}Z`);
      done.setAttribute("d", gone > 0.001 ? arc(0, gone) : "");
      posts.setAttribute(
        "d",
        // A post under every panel, and a scale of ten marks between two of them.
        STATIONS.map((_, i) => {
          const foot = onRing(i, at, RADIUS);
          return `M${seen(foot)}L${seen({ ...foot, y: -LIFT })}`;
        }).join("") +
          Array.from({ length: STATIONS.length * 10 }, (_, i) => {
            const out = onRing(i / 10, at, RADIUS + (i % 10 ? 9 : 18));
            return `M${seen(onRing(i / 10, at, RADIUS))}L${seen({ ...out, z: out.z + (i % 10 ? 9 : 18) })}`;
          }).join(""),
      );
      run.setAttribute("transform", `translate(${seen(onRing(gone, at, RADIUS))})`);
      const station = Math.min(STATIONS.length - 1, Math.round(at));
      // What happens at a station is kept while the run is anywhere past it.
      const round = gone > STATIONS.length - 0.3;
      const beat = Math.floor(at) >= station || at >= station ? rest : 0;
      const step =
        Math.round((at > station + 0.001 && station < STATIONS.length - 1 ? 1 : beat) * 25) / 25;
      setNow((now) =>
        now.station === station && now.rest === step && now.round === round
          ? now
          : { station, rest: step, round },
      );
      onStation(gone);
      return false;
    });
  }, [reduced, onStation, locale]);

  return (
    <div
      ref={box}
      className="ring-stage"
      style={{ perspective: LENS, perspectiveOrigin: `50% ${EYE}px` }}
    >
      <svg className="space-lines" aria-hidden="true">
        <path className="ring-floor" />
        <path className="ring-done" />
        <path className="ring-posts" />
      </svg>
      <div className="space-camera">
        {STATIONS.map((id, i) => {
          const panel = all[id];
          return (
            <div key={id} className="ring-panel" data-front={i === station}>
              <div
                className="ring-sheet"
                style={{ zoom: panel.zoom, marginLeft: -WIDTH / 2, top: -panel.height }}
              >
                <PanelFace
                  panel={panel}
                  rest={i < station ? 1 : i === station ? rest : 0}
                  round={round}
                />
              </div>
            </div>
          );
        })}
      </div>
      <svg className="space-lines" aria-hidden="true">
        <g className="ring-run">
          <circle r="11" />
          <circle r="4.5" />
        </g>
      </svg>
    </div>
  );
}

export function LoopRing() {
  const T = S.rsiLoop;
  const { locale } = useSiteLocale();
  const words = openSpaceStrings(locale);
  const room = useMedia(ROOM);
  const reduced = usePrefersReducedMotion();
  const row = useRef<HTMLOListElement>(null);
  const all = panels(locale);
  const [onStation] = useState(() => (at: number) => {
    row.current?.querySelectorAll<HTMLElement>("li").forEach((step, i) => {
      step.style.setProperty("--done", clamp(at - i).toFixed(3));
      step.dataset.state =
        Math.round(at) === i || (i === STATIONS.length - 1 && at > i)
          ? "now"
          : at > i
            ? "done"
            : "ahead";
    });
  });
  // In the column the panels keep their proportions and fill what the phone gives them.
  useLayoutEffect(() => {
    const column = row.current;
    if (!column || room) return;
    const fit = new ResizeObserver(() =>
      column.style.setProperty("--fit", String(Math.min(1, column.clientWidth / WIDTH))),
    );
    fit.observe(column);
    return () => fit.disconnect();
  }, [room]);
  return (
    <section className="ring-section">
      <div id="rsi-loop" className="section-anchor">
        <div id="self-evolution" className="section-anchor" />
        <div id="rsi" className="section-anchor" />
        <div className="ring-scroll" data-room={room} data-still={reduced}>
          <div className="ring-hold">
            <div className="ring-words">
              <FocusHeading point={T.title} rest={T.lead} className="section-heading max-w-5xl" />
            </div>
            {room && (
              <div role="img" aria-label={words.ring} className="ring-window">
                <Ring reduced={reduced} onStation={onStation} />
              </div>
            )}
            <ol ref={row} className="ring-steps">
              {STATIONS.map((id, i) => (
                <li key={id}>
                  <b>{i + 1}</b>
                  <div>
                    <strong>{T.steps[id].name}</strong>
                    <span>{T.steps[id].note}</span>
                  </div>
                  {!room && (
                    <div className="ring-flat" aria-hidden="true">
                      <PanelFace panel={all[id]} rest={1} />
                    </div>
                  )}
                </li>
              ))}
            </ol>
          </div>
        </div>
        <p className="ring-demo">{words.demo}</p>
        <dl className="ring-modes">
          <div>
            <dt>
              <ExploreIcon className="h-5 w-5" />
              {T.explore.name}
            </dt>
            <dd>{T.explore.desc}</dd>
          </div>
          <div>
            <dt>
              <EvolveIcon className="h-5 w-5" />
              {T.evolve.name}
            </dt>
            <dd>{T.evolve.desc}</dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
