/**
 * The mark that leads a workbench's row on the Plugins tab's Workbenches sub-page
 * (agent-workbenches.tsx).
 *
 * - The mark is the workbench's own App Center icon when its manifest names one that reads clean
 *   (an image the server serves; a monochrome one drawn in the tile's ink), else its plugin's
 *   icon on the tile, else the anvil tile.
 */
import { useState, type ReactNode } from "react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { AnvilIcon } from "lucide-react";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";

/** Edge of the row's mark, in px: the tile every settings row leads with. */
const MARK_PX = 36;

/**
 * The row's mark: the declared App Center icon, else (and when its image fails to load) the
 * plugin's icon on the tile, else the anvil tile.
 */
export function WorkbenchMark({
  workbench,
  pluginIcon,
}: {
  workbench: WorkbenchInfo;
  /** The icon of the plugin the workbench came from, when it came from one. */
  pluginIcon?: IconRef | undefined;
}) {
  const { icon } = workbench;
  const tile = (shown: IconRef | undefined) => (
    <SkillTile name={workbench.id} fallback={AnvilIcon} {...(shown ? { icon: shown } : {})} />
  );
  // A monochrome icon is a line drawing: it takes the tile's tint, as a skill's icon does.
  if (icon === undefined) return tile(pluginIcon);
  if (icon.tint) return tile(icon);
  return <MarkImage url={icon.url} fallback={tile(pluginIcon)} />;
}

/**
 * A full-colour icon image at the mark's edge; the fallback when it fails to load. A new URL (a
 * new revision) is tried afresh.
 */
function MarkImage({ url, fallback }: { url: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (failed === url) return <>{fallback}</>;
  return (
    <img
      src={url}
      alt=""
      aria-hidden
      width={MARK_PX}
      height={MARK_PX}
      draggable={false}
      decoding="async"
      onError={() => setFailed(url)}
      className="block size-9 shrink-0 rounded-lg object-contain"
    />
  );
}
