/**
 * The drawings of a settings dialog's pages: Kubai's colour style, in the page's own accent.
 */
import type { KubaiIconComponent } from "kubai-icons-react";
import * as Color from "kubai-icons-react";

interface PageIcon {
  icon: KubaiIconComponent;
  color: string;
}

const page = (icon: KubaiIconComponent, color: string): PageIcon => ({ icon, color });

/** By the page's key. Any other name gets the app window. */
// Each page's own accent, which tells it from its neighbours in any theme.
const PAGE_ICONS: Readonly<Record<string, PageIcon>> = {
  general: page(Color.SettingsIcon, "#64748B"),
  members: page(Color.UsersIcon, "#8B5CF6"),
  defaults: page(Color.SlidersIcon, "#6366F1"),
  security: page(Color.ShieldCheckIcon, "#22C55E"),
  multimodal: page(Color.CpuIcon, "#22C55E"),
};

const FALLBACK_ICON = page(Color.AppWindowIcon, "#64748B");

function pageIcon(name: string | undefined): PageIcon {
  return (
    (name !== undefined && Object.hasOwn(PAGE_ICONS, name) && PAGE_ICONS[name]) || FALLBACK_ICON
  );
}

/** A page's icon at a row's size, in its accent. */
export function PageIconMark({ name, box = 16 }: { name: string | undefined; box?: number }) {
  const { icon: Icon, color } = pageIcon(name);
  return (
    <Icon
      aria-hidden
      size={box}
      color={color}
      style={{ width: box, height: box, flexShrink: 0 }}
      trigger="none"
    />
  );
}
