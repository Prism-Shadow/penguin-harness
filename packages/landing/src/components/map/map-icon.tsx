/** The line icons of the modules and the repositories. */
import { ICONS } from "../../../../ui/src/components/icons/icons";
import type { IconName } from "../../../../ui/src/components/icons/icons";
import type { CanvasNode } from "../../lib/map/source";

export function MapIcon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={ICONS[name]} />
    </svg>
  );
}

export const NodeIcon = ({ node: { icon } }: { node: CanvasNode }) =>
  icon && <MapIcon name={icon} />;
