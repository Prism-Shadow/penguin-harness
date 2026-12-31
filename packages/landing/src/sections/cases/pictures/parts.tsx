/** What the pictures share: a window, and a part that comes in. Their looks are in cases.css. */
import type { CSSProperties, ReactNode } from "react";

/**
 * A part of a picture that is there once `on`, `delay` ms after the step that brings it. It keeps
 * its place while it is not, so nothing around it moves.
 */
export function Reveal({
  on,
  delay = 0,
  className = "",
  children,
}: {
  on: boolean;
  delay?: number;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={`case-in ${className}`} data-on={on} style={after(delay)}>
      {children}
    </div>
  );
}

/** Starts an element's transitions `ms` after its step begins. */
export function after(ms: number): CSSProperties {
  return { "--case-delay": `${ms}ms` } as CSSProperties;
}

export function Window({
  title,
  className = "",
  children,
}: {
  title: ReactNode;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`case-window ${className}`}>
      <div className="case-window-bar">
        <i />
        <i />
        <i />
        <span>{title}</span>
      </div>
      {children}
    </div>
  );
}
