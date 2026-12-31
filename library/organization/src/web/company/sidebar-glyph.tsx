/**
 * Company mode's sidebar draws its controls and marks the way the shell's sidebar does
 * (packages/web/src/web-app/sidebar/nav-icon.tsx): Kubai's line style in the text colour, at the
 * shell's icon size, which follows the reader's text size. Every icon in the sidebar is Kubai
 * (DESIGN.md §Iconography: one component, one set).
 *
 * Kubai's built-in hover motion runs 760ms to 2.5s on a timing the library does not let us set,
 * far outside the kit's spring tokens (DESIGN.md §Motion), so it is off (`trigger="none"`): the
 * row's hover is the kit's colour fade on effects.fast.
 */
import type { CSSProperties } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import { KUBAI_STROKE, kubaiSize } from "@prismshadow/penguin-web/internal";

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
  const { size, style: sized } = kubaiSize(box);
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={KUBAI_STROKE}
      trigger="none"
      {...(className !== undefined ? { className } : {})}
      style={{ ...sized, ...style }}
    />
  );
}
