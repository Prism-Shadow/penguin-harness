/** What the diagrams of the map are drawn with. Their colours are in figure.css. */
/** `accent` is what a diagram is about, `quiet` the rest. */
export type Tone = "accent" | "quiet";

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
