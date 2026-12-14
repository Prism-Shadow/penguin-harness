import type { KubaiIconComponent, KubaiIconProps } from "kubai-icons-react"
import {
  ActivityIcon,
  BellIcon,
  BookOpenIcon,
  BotIcon,
  BrainIcon,
  ChartBarIcon,
  CpuIcon,
  CreditCardIcon,
  FileTextIcon,
  FolderIcon,
  GridIcon,
  LaptopIcon,
  MessageCircleIcon,
  PaletteIcon,
  ServerIcon,
  SettingsIcon,
  ShieldCheckIcon,
  TriangleAlertIcon,
  KeyboardIcon,
  UserIcon,
} from "kubai-icons-react"

/**
 * PenguinHarness's own sidebar draws Kubai icons in two of Kubai's styles (DESIGN.md §Iconography).
 *
 * - Destinations (Sessions, Agents, Machines, Settings …) use Kubai's layered colour style, each in
 *   its own accent, the way icons.kubai.design shows them, so places read apart at a glance. Import
 *   them from `kubai-icons-react`; this map gives each its colour.
 * - Controls (chevrons, more, add, the sidebar toggle, loaders) use Kubai's line style from
 *   `kubai-icons-react/line`, in the text colour. A layered control in one ink reads as a blob.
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
  [BellIcon, "#F97316"],
  [KeyboardIcon, "#6366F1"],
  [UserIcon, "#0EA5E9"],
  [PaletteIcon, "#EC4899"],
  [BrainIcon, "#EC4899"],
  [ActivityIcon, "#EF4444"],
  [SettingsIcon, "#64748B"],
  [TriangleAlertIcon, "#EF4444"],
  [ShieldCheckIcon, "#F97316"],
  [CreditCardIcon, "#10B981"],
])

/*
 * Line icons are matched to Lucide by eye: Kubai draws with more inner margin (at 16px a glyph spans
 * about 12px where Lucide's spans 13.3px), so a line icon renders 18/16 larger, its stroke scaled
 * down by as much, and a negative margin keeps the layout box at `box`.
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
  if (accent) {
    return <Icon size={box} color={accent} style={{ width: box, height: box, flexShrink: 0, ...style }} {...props} />
  }
  const size = box * SCALE
  const inset = (box - size) / 2
  return (
    <Icon
      size={size}
      strokeWidth={STROKE}
      style={{ width: size, height: size, margin: inset, flexShrink: 0, ...style }}
      {...props}
    />
  )
}
