/**
 * The plate a Floe block sits on: one solid object in the reply, with an edge all the way round,
 * so a reader sees at once where the block starts and ends. It carries the `ui-floe` hook, which
 * a theme may draw its own way; the tokens alone already follow the theme.
 *
 * One plate per block. Inside a plate (`useFloeDepth() > 0`) the same component draws a section
 * instead: a title over its content, ruled off from what precedes it, with no box, fill or
 * shadow of its own. So a card in a card never makes boxes in boxes, and a component does not
 * ask where it stands.
 *
 * The plate is a size container: its parts answer to the plate's width, never the window's,
 * because the same reply is drawn in the conversation's column, in the narrow subagent panel and
 * on a phone.
 */
import { createContext, useContext } from "react";
import type { ReactNode } from "react";
import "./floe.css";

const Depth = createContext(0);

/** How many plates and sections stand around this one: 0 on the page. */
export function useFloeDepth(): number {
  return useContext(Depth);
}

/** Content laid out inside a plate that draws no plate of its own (a tab's body). */
export function FloeInside({ children }: { children: ReactNode }) {
  return <Depth.Provider value={useFloeDepth() + 1}>{children}</Depth.Provider>;
}

export interface PlateProps {
  /** The component drawn, for styles and tests. */
  kind: string;
  title?: ReactNode;
  subtitle?: ReactNode;
  /** Before the title: a mark that says something the title does not. */
  mark?: ReactNode;
  /** At the head's far end: a state badge, a table switch. */
  aside?: ReactNode;
  /** The quiet line under the body: source and time, or the block's buttons. */
  foot?: ReactNode;
  /** The accessible name where there is no title. */
  label?: string;
  /** The block is still being written. */
  busy?: boolean;
  children?: ReactNode;
}

export function Plate({
  kind,
  title,
  subtitle,
  mark,
  aside,
  foot,
  label,
  busy = false,
  children,
}: PlateProps) {
  const depth = useFloeDepth();
  const headed = title !== undefined || aside !== undefined;
  const name = typeof title === "string" ? title : label;
  const head = headed && (
    <div data-slot="head" className="floe-head">
      <div className="floe-titles">
        <div data-slot="title" className="floe-title">
          {mark}
          <span className="min-w-0">{title}</span>
        </div>
        {subtitle !== undefined && <div className="floe-note">{subtitle}</div>}
      </div>
      {aside !== undefined && <div className="shrink-0">{aside}</div>}
    </div>
  );
  const body = (
    <div data-slot="body" className="floe-body">
      <Depth.Provider value={depth + 1}>{children}</Depth.Provider>
    </div>
  );
  const end = foot !== undefined && (
    <div data-slot="foot" className="floe-foot">
      {foot}
    </div>
  );
  if (depth > 0) {
    return (
      <section data-floe={kind} aria-label={name} className="floe-section">
        {head}
        {body}
        {end}
      </section>
    );
  }
  return (
    <section
      data-floe={kind}
      data-reveal
      aria-label={name}
      aria-busy={busy || undefined}
      className="floe floe-plate ui-floe rounded-lg border border-line-emphasis bg-surface text-sm text-fg shadow-sm"
    >
      {head}
      {body}
      {end}
    </section>
  );
}
