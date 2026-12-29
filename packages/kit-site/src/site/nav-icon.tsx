import type { KubaiIconComponent, KubaiIconProps } from "kubai-icons-react"
import {
  ActivityIcon,
  BellIcon,
  BlocksIcon,
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  BroomIcon,
  ChartBarIcon,
  CpuIcon,
  CreditCardIcon,
  FileTextIcon,
  FolderIcon,
  GlobeIcon,
  GridIcon,
  ImageIcon,
  LaptopIcon,
  MessageCircleIcon,
  PaletteIcon,
  ServerIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShieldIcon,
  TriangleAlertIcon,
  KeyboardIcon,
  LayoutDashboardIcon,
  UserIcon,
  WorkflowIcon,
} from "kubai-icons-react"

/**
 * PenguinHarness's own sidebar draws Kubai icons in two of Kubai's styles (DESIGN.md §Iconography).
 *
 * - Destinations (Sessions, Agents, Machines, Settings …) use Kubai's layered colour style, each in
 *   its own accent, the way icons.kubai.design shows them, so places read apart at a glance. Import
 *   them from `kubai-icons-react`; this map gives each its colour.
 * - Controls (chevrons, more, add, the sidebar toggle, loaders) use Kubai's line style from
 *   `kubai-icons-react/line`, in the text colour. A layered control in one ink reads as a blob.
 *
 * Neither plays Kubai's hover motion (`trigger="none"`, as the Web App's sidebar): its tween runs
 * outside the kit's motion tokens, and a bound trigger makes the drawing take focus on a press and
 * flash the browser's outline (DESIGN.md §Motion). The icon takes its control's ink, which fades
 * with the control.
 */
export const navAccent = new Map<KubaiIconComponent, string>([
  [MessageCircleIcon, "#3B82F6"],
  [BotIcon, "#8B5CF6"],
  [ServerIcon, "#22C55E"],
  [CpuIcon, "#22C55E"],
  [LaptopIcon, "#0EA5E9"],
  [FolderIcon, "#F59E0B"],
  [FileTextIcon, "#F59E0B"],
  [BookOpenIcon, "#14B8A6"],
  [ChartBarIcon, "#6366F1"],
  [GridIcon, "#6366F1"],
  // Workbenches, as the Web App draws them (packages/web sidebar nav-icon.tsx `dashboard`).
  [LayoutDashboardIcon, "#6366F1"],
  [BellIcon, "#F97316"],
  [KeyboardIcon, "#6366F1"],
  [UserIcon, "#0EA5E9"],
  [PaletteIcon, "#EC4899"],
  [BrainIcon, "#EC4899"],
  [ActivityIcon, "#EF4444"],
  [SettingsIcon, "#64748B"],
  // Pages of Settings, as the Web App draws them (library/setting settings-kit.tsx `PAGE_ICONS`).
  [ShieldIcon, "#22C55E"],
  [GlobeIcon, "#14B8A6"],
  [BroomIcon, "#14B8A6"],
  [TriangleAlertIcon, "#EF4444"],
  [ShieldCheckIcon, "#F97316"],
  [CreditCardIcon, "#10B981"],
  // This site’s own places (site-nav.tsx).
  [BlocksIcon, "#3B82F6"],
  [WorkflowIcon, "#F59E0B"],
  [ImageIcon, "#0EA5E9"],
])

/*
 * Line icons are matched to Lucide by eye: Kubai draws with more inner margin (at 16px a glyph spans
 * about 12px where Lucide's spans 13.3px), so a line icon paints 18/16 larger, its stroke thinned by
 * as much. The layout box stays `box`: the icon is laid out at `box` and painted larger with
 * `transform`, so no inline margin is set and a caller's `ml-auto` / `ms-auto` still places it (an
 * inline `margin` shorthand used to override it, and a trailing chevron hugged its label).
 */
const SCALE = 18 / 16
const STROKE = 1.75 / SCALE

export function NavIcon({
  icon: Icon,
  box = 16,
  color,
  style,
  ...props
}: { icon: KubaiIconComponent; box?: number } & KubaiIconProps) {
  const accent = color ?? navAccent.get(Icon)
  // In rem: an icon grows with the reader's text size, as the row it stands in does.
  const side = `${box / 16}rem`
  if (accent) {
    return <Icon size={box} color={accent} style={{ width: side, height: side, flexShrink: 0, ...style }} {...props} trigger="none" />
  }
  return (
    <Icon
      size={box}
      strokeWidth={STROKE}
      style={{ width: side, height: side, transform: `scale(${SCALE})`, flexShrink: 0, ...style }}
      {...props}
      trigger="none"
    />
  )
}
