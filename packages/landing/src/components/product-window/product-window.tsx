/**
 * The product as the page draws it: its window, its message, its line of work, its composer, and
 * a part that comes in. The look is the app's default theme, Frost (packages/ui/src/themes/modern),
 * in both modes, without the app's stylesheet: a picture of the app must be on screen with the
 * page, and the app itself is some 2 MB of script.
 *
 * Everything that moves is a transition into the finished state, never a keyframe, so reduced
 * motion leaves the finished picture.
 */
import type { CSSProperties, ReactNode } from "react";
import { SiteGlyph } from "@prismshadow/penguin-ui/site";
import type { SiteGlyphName } from "@prismshadow/penguin-ui/site";
import "./product-window.css";

export function ProductWindow({
  className = "",
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return <div className={`pw ${className}`}>{children}</div>;
}

/** The three window buttons, as the system draws them for a window that is not in front. */
export function WindowDots() {
  return (
    <span className="pw-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** The bar of a window that has no navigation column: the buttons, then what it shows. */
export function WindowBar({ children }: { children: ReactNode }) {
  return (
    <div className="pw-bar">
      <WindowDots />
      {children}
    </div>
  );
}

/** What the person wrote. */
export function UserMessage({ children }: { children: ReactNode }) {
  return <p className="pw-user">{children}</p>;
}

/** A finished piece of the agent's work: the tool, what it did. */
export function WorkLine({ tool, children }: { tool: string; children: ReactNode }) {
  return (
    <p className="pw-work">
      <b>{tool}</b>
      <span>{children}</span>
      <SiteGlyph name="chevronRight" />
    </p>
  );
}

/** The message box, at rest. */
export function Composer({ placeholder, model }: { placeholder: string; model: string }) {
  const icons: readonly SiteGlyphName[] = ["plus", "shieldHalf", "bookOpen"];
  return (
    <div className="pw-composer">
      <p>{placeholder}</p>
      <div>
        {icons.map((name) => (
          <SiteGlyph key={name} name={name} data-glyph={name} />
        ))}
        <span className="pw-composer-model">
          {model}
          <SiteGlyph name="chevronDown" />
        </span>
        <span className="pw-send">
          <SiteGlyph name="arrowUp" />
        </span>
      </div>
    </div>
  );
}

/** Starts an element's transitions `ms` after its step begins. */
export function after(ms: number): CSSProperties {
  return { "--pw-delay": `${ms}ms` } as CSSProperties;
}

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
    <div className={`pw-in ${className}`} data-on={on} style={after(delay)}>
      {children}
    </div>
  );
}
