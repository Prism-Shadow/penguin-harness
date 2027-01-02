/**
 * The RSI algorithms every app evolves through, the film's fan: six apps with their scores on the
 * left, PenguinHarness in the middle as the hub with its one RSI interface, and the ten RSI
 * toolkits on the right. Every app connects to PenguinHarness and PenguinHarness to every
 * toolkit; no app is wired to a toolkit directly. On a wide screen the lines are laid out at the
 * width shown; narrower, the three parts stack. In view work travels the lines and every app's
 * score climbs at once, then rests before the next replay; reduced motion shows the scores
 * reached.
 */
import type { CSSProperties } from "react";
import { S } from "../lib/strings";
import { RSI_TOOLKITS } from "../lib/rsi-stats";
import { Section } from "../components/section";
import { AppMark, appName, type AppKey } from "../components/application-diagrams";
import { useStoryScene } from "../components/story-scene";
import { useWidth } from "../lib/use-width";

/** The apps and their scores before and after the climb (the film's). */
const APPS: ReadonlyArray<{ app: AppKey; from: number; to: number }> = [
  { app: "contracts", from: 52, to: 81 },
  { app: "competitor", from: 48, to: 77 },
  { app: "support", from: 55, to: 84 },
  { app: "data", from: 50, to: 79 },
  { app: "weekly", from: 46, to: 75 },
  { app: "legal", from: 53, to: 82 },
];

/** The toolkits' names as their plugins publish them; the project's own loop is "Default RSI". */
const TOOLKITS = RSI_TOOLKITS.map((t) => (t.href === null ? `${t.label} RSI` : t.label));

const LAST_STEP = 6;
const TICK_MS = 700;
const REST_TICKS = 8;

/** The fan's geometry on a wide screen, in px: row heights, the side columns and the card. */
const FAN_FROM = 1024;
const ALGO_ROW = 44;
const APP_ROW = 64;
const APPS_W = 292;
const ALGOS_W = 248;
const CARD_W = 232;
const HEIGHT = TOOLKITS.length * ALGO_ROW;
const MID_Y = HEIGHT / 2;
const appY = (i: number) => (HEIGHT - APPS.length * APP_ROW) / 2 + APP_ROW * (i + 0.5);
const algoY = (i: number) => ALGO_ROW * (i + 0.5);

const curve = (x0: number, y0: number, x1: number, y1: number) => {
  const m = Math.round((x0 + x1) / 2);
  return `M${x0},${y0} C${m},${y0} ${m},${y1} ${x1},${y1}`;
};

export function RsiInterface() {
  const c = S.rsi;
  const { ref, running, step } = useStoryScene<HTMLDivElement>(LAST_STEP, TICK_MS, REST_TICKS);
  const { ref: box, width } = useWidth<HTMLDivElement>(1100);
  const fan = width >= FAN_FROM;
  const cardLeft = Math.round(width / 2 - CARD_W / 2);
  const cardRight = cardLeft + CARD_W;
  const inbound = APPS.map((_, i) => curve(APPS_W, appY(i), cardLeft, MID_Y));
  const outbound = TOOLKITS.map((_, i) => curve(cardRight, MID_Y, width - ALGOS_W, algoY(i)));
  return (
    <Section id="rsi" eyebrow={c.eyebrow} title={c.title} subtitle={c.subtitle}>
      <div
        ref={ref}
        className="story-stage story-rsi"
        data-story-diagram=""
        data-active={running}
        data-fan={fan || undefined}
        role="group"
        aria-label={c.iface}
      >
        <div ref={box} className="rsi-field" style={fan ? { height: HEIGHT } : undefined}>
          {fan && (
            <svg
              viewBox={`0 0 ${width} ${HEIGHT}`}
              width={width}
              height={HEIGHT}
              aria-hidden="true"
            >
              {[...inbound, ...outbound].map((d) => (
                <path key={d} d={d} className="rsi-line" />
              ))}
              {running &&
                [...inbound, ...outbound].map((d, i) => (
                  <circle key={`dot-${d}`} r="3.5" className="rsi-dot">
                    <animateMotion
                      dur={i < inbound.length ? "1.4s" : "1.6s"}
                      begin={`${(i < inbound.length ? i * 0.21 : 0.7 + (i - inbound.length) * 0.13).toFixed(2)}s`}
                      repeatCount="indefinite"
                      path={d}
                      calcMode="linear"
                    />
                  </circle>
                ))}
            </svg>
          )}
          <ul
            className="rsi-apps"
            style={fan ? ({ "--rsi-apps-w": `${APPS_W}px` } as CSSProperties) : undefined}
          >
            {APPS.map((a, i) => {
              const score = Math.round(a.from + ((a.to - a.from) * step) / LAST_STEP);
              return (
                <li key={a.app} style={fan ? { top: appY(i) - APP_ROW / 2 } : undefined}>
                  <AppMark app={a.app} size={36} />
                  <span className="rsi-app-name">{appName(a.app)}</span>
                  <span className="rsi-bar" aria-hidden="true">
                    <span style={{ transform: `scaleX(${score / 100})` }} />
                  </span>
                  <span className="rsi-score">{score}</span>
                </li>
              );
            })}
          </ul>
          <div className="rsi-center">
            <span className="story-chip story-chip-blue">{c.pairs}</span>
            <div className="product-scene rsi-card">
              <strong>
                <img
                  src={`${import.meta.env.BASE_URL}penguin-logo.svg`}
                  alt=""
                  width={24}
                  height={24}
                />
                <span className="site-ui-brand-name text-lg">PenguinHarness</span>
              </strong>
              <span>{c.iface}</span>
            </div>
          </div>
          <ul
            className="rsi-algos"
            style={fan ? ({ "--rsi-algos-w": `${ALGOS_W}px` } as CSSProperties) : undefined}
          >
            {TOOLKITS.map((name, i) => (
              <li key={name} style={fan ? { top: algoY(i) - ALGO_ROW / 2 } : undefined}>
                <strong>{name}</strong>
                <small>{c.toolkit}</small>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Section>
  );
}
