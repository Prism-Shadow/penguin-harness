/** A control icon: a Kubai line drawing (`kubai-icons-react/line`) in the text colour. */
import type { CSSProperties } from "react";
import type { KubaiIconComponent } from "kubai-icons-react";
import { KUBAI_STROKE, kubaiSize } from "../../lib/kubai-size";

export function ControlIcon({
  icon: Icon,
  box = 16,
  style,
}: {
  icon: KubaiIconComponent;
  box?: number;
  style?: CSSProperties;
}) {
  const { size, style: sized } = kubaiSize(box);
  return (
    <Icon
      aria-hidden
      size={size}
      strokeWidth={KUBAI_STROKE}
      style={{ ...sized, ...style }}
      trigger="none"
    />
  );
}
