/** An arrow that fills its cell of a drawing's grid: a line, its head, and what stands on it. */
import type { ReactNode } from "react";

export function Arrow({
  to,
  label,
  lit = false,
  broken = false,
  className = "",
  children,
}: {
  to: "right" | "left" | "down" | "up";
  label?: string;
  lit?: boolean;
  /** Nothing passes just now, or only if something fails. */
  broken?: boolean;
  className?: string;
  /** Stands on the line. */
  children?: ReactNode;
}) {
  return (
    <span
      className={`mo-arrow ${className}`}
      data-to={to}
      data-lit={lit ? "" : undefined}
      data-broken={broken ? "" : undefined}
    >
      {children}
      {label && <span className="mo-arrow-label">{label}</span>}
    </span>
  );
}
