/** What stands on a canvas: a card with an icon, a name and a phrase, and a line's head. */
import type { ComponentPropsWithoutRef, ReactNode } from "react";

export function CardHead({ icon, title, id }: { icon: ReactNode; title: ReactNode; id?: string }) {
  return (
    <span className="cv-name">
      <span className="cv-tile">{icon}</span>
      <strong id={id}>{title}</strong>
    </span>
  );
}

export function CardButton({
  id,
  icon,
  title,
  line,
  lit,
  className = "",
  children,
  ...rest
}: {
  id: string;
  icon: ReactNode;
  title: string;
  line: string;
  lit: boolean;
} & Omit<ComponentPropsWithoutRef<"button">, "id" | "title">) {
  return (
    <button
      type="button"
      className={`cv-card ${className}`}
      data-card={id}
      data-lit={lit ? "" : undefined}
      aria-labelledby={`cv-${id}`}
      aria-describedby={`cv-${id}-line`}
      {...rest}
    >
      <CardHead id={`cv-${id}`} icon={icon} title={title} />
      <span id={`cv-${id}-line`} className="cv-line">
        {line}
      </span>
      {children}
    </button>
  );
}

/** The head of a line, for `marker-end`. */
export function ArrowHead({ id }: { id: string }) {
  return (
    <marker
      id={id}
      viewBox="0 0 8 8"
      refX="7"
      refY="4"
      markerWidth="8"
      markerHeight="8"
      markerUnits="userSpaceOnUse"
      orient="auto"
    >
      <path d="M0 0.5L7.5 4L0 7.5Z" fill="context-stroke" />
    </marker>
  );
}
