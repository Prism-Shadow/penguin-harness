/**
 * What every figure of a key design is drawn with, so that all of them read as one picture: the
 * model at the left, the tools at the right, the harness around them, and between them what
 * travels. Only what the figure is about is in the accent; the rest stays grey. The parts are
 * grids and flex rows, so a figure has the same shape on a phone.
 */
import type { CSSProperties, ReactNode } from "react";
import { useSiteLocale } from "@prismshadow/penguin-ui/site";
import type { IconName } from "../../../../../ui/src/components/icons/icons";
import { MapIcon } from "../map-icon";

/** The words of one figure, kept beside it in both languages. */
export function useWords<T>(words: { zh: T; en: T }): T {
  const { locale } = useSiteLocale();
  return words[locale];
}

/** `accent` is the idea itself, `quiet` what is there anyway, `gone` what does not happen. */
export type Tone = "accent" | "quiet" | "gone";

export function Box({
  title,
  note,
  icon,
  tone = "quiet",
  className = "",
  children,
}: {
  title?: string;
  note?: string;
  icon?: IconName;
  tone?: Tone;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`dg-box ${className}`} data-tone={tone}>
      {icon && <MapIcon name={icon} />}
      {(title || note) && (
        <span>
          {title && <b>{title}</b>}
          {note && <small>{note}</small>}
        </span>
      )}
      {children}
    </div>
  );
}

export type Direction = "right" | "left" | "down" | "up";

/** A line with a head that fills the room it is given; its label stands above it, or beside. */
export function Arrow({
  to,
  label,
  tone = "quiet",
  headless = false,
  className = "",
}: {
  to: Direction;
  label?: string;
  tone?: Tone;
  /** The line goes on into the next piece. */
  headless?: boolean;
  className?: string;
}) {
  return (
    <span
      className={`dg-arrow ${className}`}
      data-to={to}
      data-tone={tone}
      data-headless={headless ? "" : undefined}
    >
      {label && <span>{label}</span>}
    </span>
  );
}

/** One thing that travels between the two sides. With a box in the way, the line passes it and the head is at its end. */
export function Lane({
  to,
  label,
  tone = "quiet",
  children,
}: {
  to: "right" | "left";
  label?: string;
  tone?: Tone;
  children?: ReactNode;
}) {
  if (!children)
    return (
      <div className="dg-lane">
        <Arrow to={to} label={label} tone={tone} />
      </div>
    );
  return (
    <div className="dg-lane" data-through="">
      <Arrow to={to} tone={tone} headless={to === "right"} />
      {children}
      <Arrow to={to} tone={tone} headless={to === "left"} />
    </div>
  );
}

/** The dashed line around what the harness does. */
export function Harness({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`dg-harness ${className}`}>
      <span className="dg-harness-name">PenguinHarness</span>
      {children}
    </div>
  );
}

const SIDES = { zh: { model: "模型", tools: "工具" }, en: { model: "Model", tools: "Tools" } };

/** The loop every figure starts from: the model, what travels, the tools. */
export function Loop({
  model,
  tools,
  modelTone,
  toolsTone,
  children,
}: {
  model?: ReactNode;
  tools?: ReactNode;
  modelTone?: Tone;
  toolsTone?: Tone;
  children: ReactNode;
}) {
  const words = useWords(SIDES);
  return (
    <Harness>
      <div className="dg-loop">
        <Box title={words.model} tone={modelTone} className="dg-side">
          {model}
        </Box>
        <div className="dg-lanes">{children}</div>
        <Box title={words.tools} tone={toolsTone} className="dg-side">
          {tools}
        </Box>
      </div>
    </Harness>
  );
}

/** What was measured, beside the drawing. */
export function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="dg-panel">
      <p>{title}</p>
      {children}
    </div>
  );
}

export interface Bar {
  label: string;
  value: number;
  /** As written over the bar. */
  shown: string;
  /** How much better or worse, behind the number. */
  change?: string;
  accent?: boolean;
}

/** Standing bars from zero, each with its number; the one the design is about in the accent. */
export function Bars({ title, bars, max }: { title: string; bars: readonly Bar[]; max?: number }) {
  const top = max ?? Math.max(...bars.map(({ value }) => value));
  return (
    <Panel title={title}>
      <ul className="dg-bars">
        {bars.map(({ label, value, shown, change, accent }) => (
          <li key={label} data-tone={accent ? "accent" : "quiet"}>
            <span className="dg-bar" style={{ "--part": value / top } as CSSProperties}>
              <b>
                {shown}
                {change && <em>{change}</em>}
              </b>
              <i />
            </span>
            <span className="dg-bar-name">{label}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}
