/** In, out, and back to the whole map. */
import { MapIcon } from "./map-icon";
import { S } from "../../lib/strings";

export function ZoomControls({
  onIn,
  onOut,
  onHome,
}: {
  onIn: () => void;
  onOut: () => void;
  onHome: () => void;
}) {
  const buttons = [
    { icon: "plus", label: S.map.zoomIn, act: onIn },
    { icon: "minus", label: S.map.zoomOut, act: onOut },
    { icon: "cornersOut", label: S.map.wholeMap, act: onHome },
  ] as const;
  return (
    <div className="map-zoom" role="group" aria-label={S.map.zoom}>
      {buttons.map(({ icon, label, act }) => (
        <button key={icon} type="button" aria-label={label} title={label} onClick={act}>
          <MapIcon name={icon} />
        </button>
      ))}
    </div>
  );
}
