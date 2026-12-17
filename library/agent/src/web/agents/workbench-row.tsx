/**
 * The mark that leads a workbench's row on the Plugins tab's Workbenches sub-page
 * (agent-workbenches.tsx).
 *
 * - The mark is the colour icon its App Center declaration names, else its plugin's, filling the
 *   mark; else the workbench's own App Center icon when its manifest names one that reads clean
 *   (an image the server serves; a monochrome one drawn in the tile's ink), else its plugin's
 *   icon on the tile, else the anvil tile. A colour icon that fails to load gives way to the rest.
 */
import { useState, type ReactNode } from "react";
import type { IconRef } from "@prismshadow/penguin-library-plugin/types";
import type { WorkbenchInfo } from "@prismshadow/penguin-library-workbench";
import { AnvilIcon } from "lucide-react";
import { SkillTile } from "@prismshadow/penguin-web/internal-hub";

/** Edge of the row's mark, in px: the tile every settings row leads with. */
const MARK_PX = 36;

/**
 * The row's mark: the declared colour icon, else the plugin's, filling the mark; else the
 * declared App Center icon (a monochrome one on the skill tile, in its tint), else the plugin's
 * icon on the tile, else the anvil tile. An image that fails to load gives way to what follows it.
 */
export function WorkbenchMark({
  workbench,
  pluginIcon,
  pluginColorIcon,
}: {
  workbench: WorkbenchInfo;
  /** The icon of the plugin the workbench came from, when it came from one. */
  pluginIcon?: IconRef | undefined;
  /** That plugin's full-colour icon, when it has one. */
  pluginColorIcon?: IconRef | undefined;
}) {
  const { icon } = workbench;
  const tile = (shown: IconRef | undefined) => (
    <SkillTile name={workbench.id} fallback={AnvilIcon} {...(shown ? { icon: shown } : {})} />
  );
  // A monochrome icon is a line drawing: it takes the tile's tint, as a skill's icon does. A
  // coloured `icon` picture is not drawn here (upstream #2076): a full-colour mark is the
  // `colorIcon`; without a line drawing the tile keeps its own glyph.
  const image = icon?.tint ? icon : pluginIcon?.tint ? pluginIcon : undefined;
  const plain = tile(image);
  const color = workbench.colorIcon ?? pluginColorIcon;
  return color === undefined ? plain : <MarkImage url={color.url} fallback={plain} />;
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
