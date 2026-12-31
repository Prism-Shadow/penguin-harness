/**
 * The product in the first screen: the real app window, taken apart along its own seams. The
 * conversation, the app it made and the evaluation stand in space under one camera; as the page
 * loads they travel to their places, and the work is handed from one to the next along a hairline.
 * Scrolling turns the camera to the front and closes the pieces into the one window.
 *
 * The pieces are cut from one photograph of the app, so closed they are that photograph again.
 * What has not happened yet is covered by a patch of the pane's own colour. Under reduced motion
 * the open view stands complete.
 */
import { useLayoutEffect, useRef } from "react";
import type { CSSProperties } from "react";
import { useSiteLocale, useSiteTheme } from "@prismshadow/penguin-ui/site";
import { onScrollFrame } from "../../lib/flight/ticker";
import { usePrefersReducedMotion } from "../../lib/reduced-motion";
import { cameraTransform, clamp, LENS, project, settle } from "../../lib/space";
import type { Point } from "../../lib/space";
import { useMedia } from "../../lib/use-media";
import { useVisibleActivity } from "../../lib/visible-activity";
import { cameraAt, NAMES, NARROW, openAt, placeOf, WIDE, WINDOW } from "./apart";
import type { PieceName } from "./apart";
import { picture } from "./pictures";
import { openSpaceStrings } from "./strings";
import "./open-space.css";

/** The pieces come in from further apart, one just after the other. */
const ARRIVAL_MS = 1500;
const LAG_MS = 90;
const FROM = 0.75;
/** The eye looks from above the stage, px from its top, so that nearer sheets stand lower. */
const EYE = -300;
/** The window's top edge in the stage, px. */
const TOP = 8;
/** The navigation bar. */
const NAV = 57;

/** What the story has not brought yet, in px of the window. `at` is when it comes, in s. */
const COVERS: readonly {
  piece: PieceName;
  box: readonly [x: number, y: number, width: number, height: number];
  at: number;
  /** It lies on a striped row of the table. */
  striped?: boolean;
  /** Written from left to right in this many s; otherwise it is there at once. */
  typed?: number;
}[] = [
  { piece: "chat", box: [256, 270, 450, 36], at: 0.7, typed: 1.0 },
  { piece: "chat", box: [256, 318, 450, 36], at: 1.9 },
  { piece: "app", box: [730, 158, 464, 52], at: 2.6 },
  { piece: "app", box: [730, 212, 464, 52], at: 3.1 },
  { piece: "evaluation", box: [484, 443, 96, 33], at: 4.3 },
  { piece: "evaluation", box: [484, 479, 96, 35], at: 4.5, striped: true },
  { piece: "evaluation", box: [484, 517, 96, 32], at: 4.7 },
  { piece: "evaluation", box: [600, 443, 88, 33], at: 5.3 },
  { piece: "evaluation", box: [600, 479, 88, 35], at: 5.5, striped: true },
  { piece: "evaluation", box: [600, 517, 88, 32], at: 5.7 },
  { piece: "evaluation", box: [256, 364, 446, 34], at: 6.1, typed: 0.6 },
];

/** When the work is handed from the chat to the app, and from the app to the evaluation, in s. */
const SIGNALS = [1.6, 3.4];

export function ApartWindow() {
  const { locale } = useSiteLocale();
  const { dark } = useSiteTheme();
  const reduced = usePrefersReducedMotion();
  const view = useMedia("(min-width: 768px)") ? WIDE : NARROW;
  const T = openSpaceStrings(locale);
  const stage = useRef<HTMLDivElement>(null);
  const { ref: seen, active } = useVisibleActivity<HTMLDivElement>();
  const src = picture("window", locale, dark);

  useLayoutEffect(() => {
    const box = stage.current;
    if (!box) return;
    const find = <T extends Element>(selector: string) => box.querySelector<T>(selector)!;
    const camera = find<HTMLElement>(".space-camera");
    const pieces = NAMES.flatMap((name) => {
      const piece = view.pieces[name];
      return piece ? [{ name, piece, sheet: find<HTMLElement>(`[data-piece="${name}"]`) }] : [];
    });
    const frame = find<SVGPathElement>(".space-frame");
    const handed = [...box.querySelectorAll<SVGGElement>("g")];
    const hand = (i: number, d: string) => {
      for (const line of handed[i]!.children) line.setAttribute("d", d);
    };
    const start = performance.now();
    let last = "";
    return onScrollFrame((now) => {
      const width = box.clientWidth;
      const scale = Math.min(1.02, (width - (view === WIDE ? 48 : 32)) / view.width);
      const top = box.getBoundingClientRect().top;
      // Closed once the whole window stands under the navigation bar.
      const way = Math.max(1, top + window.scrollY - NAV - 24);
      const open = reduced ? 1 : openAt(window.scrollY / way);
      const since = reduced ? Infinity : now - start;
      const arriving = since < ARRIVAL_MS + LAG_MS * pieces.length;
      const key = `${width} ${open.toFixed(4)}`;
      if (!arriving && key === last) return false;
      last = arriving ? "" : key;
      const extra = (i: number) => FROM * (1 - settle((since - i * LAG_MS) / ARRIVAL_MS));
      const eye = { x: width / 2, y: EYE };
      const camera3d = cameraAt(view, width, scale, TOP, open * (1 + extra(0) * 0.5));
      camera.style.transform = cameraTransform(camera3d);
      box.style.setProperty("--open", clamp(open).toFixed(4));
      box.style.setProperty("--corner", `${Math.min(10, open * 60).toFixed(2)}px`);
      const at = {} as Record<PieceName, Point>;
      pieces.forEach(({ name, piece, sheet }, i) => {
        const { x, y, z } = (at[name] = placeOf(piece, open * (1 + extra(i))));
        sheet.style.transform = `translate3d(${x.toFixed(2)}px,${y.toFixed(2)}px,${z.toFixed(2)}px)`;
      });
      /** A line through points given by a piece and an offset in it, or by a place in the window. */
      const path = (...points: [from: PieceName | null, x: number, y: number][]) =>
        `M${points
          .map(([from, x, y]) => {
            const base = from ? at[from] : { x: 0, y: 0, z: 0 };
            const seen = project(camera3d, eye, { x: base.x + x, y: base.y + y, z: base.z });
            return `${seen.x.toFixed(2)} ${seen.y.toFixed(2)}`;
          })
          .join("L")}`;
      const { width: w, height: h } = view;
      if (view === WIDE) {
        // Where the pieces came from, and the way out of it.
        const seams = pieces
          .slice(0, 3)
          .flatMap(({ name, piece: { cut } }) => [
            path([null, cut.x, 0], [name, 0, 0]),
            path([null, cut.x + cut.width, 0], [name, cut.width, 0]),
            path([null, cut.x, 0], [null, cut.x, h]),
          ]);
        frame.setAttribute(
          "d",
          `${path([null, 0, 0], [null, w, 0], [null, w, h], [null, 0, h])}Z${seams.join("")}`,
        );
        const { width: far, height: low } = view.pieces.evaluation!.cut;
        const drop = at.evaluation.y - at.app.y;
        hand(0, path(["chat", 0, 0], ["chat", 480, 0], ["app", 0, 0], ["app", 480, 0]));
        hand(
          1,
          path(
            ["app", 480, 0],
            ["app", 480, drop],
            ["evaluation", far, 0],
            ["evaluation", 0, 0],
            ["evaluation", 0, low],
          ),
        );
      } else {
        frame.setAttribute("d", "");
        hand(0, path(["chat", 0, 0], ["chat", 0, 250], ["app", 0, 0], ["app", 480, 0]));
        hand(
          1,
          path(["app", 480, 0], ["app", 480, 222], ["evaluation", 476, 0], ["evaluation", 0, 0]),
        );
      }
      return arriving;
    });
  }, [reduced, locale, dark, view]);

  return (
    <div ref={seen} className="space-hero">
      <div
        ref={stage}
        className="space-stage"
        role="img"
        aria-label={T.window}
        data-live={!reduced}
        data-paused={!active}
        style={{ perspective: LENS, perspectiveOrigin: `50% ${EYE}px` }}
      >
        <svg className="space-lines" aria-hidden="true">
          <path className="space-frame" />
        </svg>
        <div className="space-camera">
          <div className="space-grid" />
          {view === WIDE && <div className="space-plate" style={WINDOW} />}
          {NAMES.map((name) => {
            const piece = view.pieces[name];
            if (!piece) return null;
            const { x, y, width, height } = piece.cut;
            return (
              <div key={name} data-piece={name} className="space-piece" style={{ width, height }}>
                <div className="space-clip">
                  {/* The whole photograph behind the piece's edges: all of it counts window px. */}
                  <div
                    className="space-picture"
                    style={{ ...WINDOW, left: -x, top: -y, backgroundImage: `url(${src})` }}
                  >
                    {name === "app" && (
                      <>
                        <div
                          className="space-first"
                          style={{ backgroundImage: `url(${picture("window-v1", locale, dark)})` }}
                        />
                        <div className="space-later" />
                      </>
                    )}
                    {name === "chat" && <div className="space-seat" />}
                    {COVERS.filter((cover) => cover.piece === name).map(
                      ({ box, at, typed, striped }) => (
                        <i
                          key={box.join()}
                          className="space-cover"
                          data-typed={typed !== undefined}
                          data-striped={striped}
                          style={{
                            left: box[0],
                            top: box[1],
                            width: box[2],
                            height: box[3],
                            animationDelay: `${at}s`,
                            animationDuration: `${typed ?? 0.25}s`,
                          }}
                        />
                      ),
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <svg className="space-lines" aria-hidden="true">
          {/* The light and its glow, on the same way. */}
          {SIGNALS.map((at) => (
            <g key={at} style={{ "--at": `${at}s` } as CSSProperties}>
              <path className="space-signal space-glow" pathLength={1} />
              <path className="space-signal" pathLength={1} />
            </g>
          ))}
        </svg>
      </div>
      <p className="space-demo">{T.demo}</p>
    </div>
  );
}
