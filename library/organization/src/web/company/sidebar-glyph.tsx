/**
 * Company mode's sidebar draws its controls and marks the way the shell's sidebar does
 * (packages/web/src/web-app/sidebar/nav-icon.tsx): Kubai's line style in the text colour, drawn
 * 18/16 larger with the stroke scaled down by as much, so a Kubai line icon matches Lucide's by
 * eye. Every icon in the sidebar is Kubai (DESIGN.md §Iconography: one component, one set).
 */
import type { CSSProperties } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";

const SCALE = 18 / 16;
const STROKE = 1.75 / SCALE;

export function SidebarGlyph({
  icon: Icon,
  box = 16,
  className,
  style,
}: {
  icon: KubaiIconComponent;
  box?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const size = box * SCALE;
  const inset = (box - size) / 2;
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={STROKE}
      {...(className !== undefined ? { className } : {})}
      style={{ width: size, height: size, margin: inset, flexShrink: 0, ...style }}
    />
  );
}
