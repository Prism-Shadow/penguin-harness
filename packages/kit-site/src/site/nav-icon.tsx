import type { KubaiIconComponent, KubaiIconProps } from "kubai-icons-react/line"

/**
 * Kubai line icons in PenguinHarness's own sidebar (DESIGN.md §Iconography), matched to Lucide by
 * eye rather than by box. Kubai draws with more inner margin: at 16px a glyph spans about 12px where
 * Lucide's spans 13.3px, so it renders 18/16 larger, with the stroke scaled down by as much so the
 * line weighs what Lucide's 1.75 does at 16px. A negative margin keeps the layout box at `box`
 * (the slot's size, 16 by default), so rows keep their height and labels their place.
 */
const SCALE = 18 / 16
const STROKE = 1.75 / SCALE

export function NavIcon({
  icon: Icon,
  box = 16,
  style,
  ...props
}: { icon: KubaiIconComponent; box?: number } & KubaiIconProps) {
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
