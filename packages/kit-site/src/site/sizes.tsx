import * as React from "react"

import { usePrefs } from "./prefs"

/** The kit's own spacing unit, which the sizes in the docs are written at. */
const KIT_UNIT = 4

function readUnit() {
  const root = getComputedStyle(document.documentElement)
  return parseFloat(root.getPropertyValue("--ui-space-unit")) * parseFloat(root.fontSize)
}

/** One spacing unit in pixels, in the look the page has now. */
export function useSpacingUnit() {
  const { look } = usePrefs()
  const [unit, setUnit] = React.useState(readUnit)
  React.useLayoutEffect(() => setUnit(readUnit()), [look])
  return unit
}

/**
 * Under a text that states sizes in pixels: they are the kit's own, and a theme with a larger unit
 * shows its parts larger. Says nothing while the page shows the kit's own sizes.
 */
export function SizesNote({ className }: { className?: string }) {
  const { lang } = usePrefs()
  const unit = useSpacingUnit()
  if (unit === KIT_UNIT) return null
  const px = Number(unit.toFixed(2))
  return (
    <p className={className ?? "text-muted-foreground text-sm text-pretty"} data-sizes-note>
      {lang === "zh"
        ? `文中的尺寸是 kit 自身的尺寸，按 ${KIT_UNIT}px 的间距单位给出；这里显示的 PenguinHarness 主题单位是 ${px}px，看到的会略大一些。`
        : `Sizes in the text are the kit’s own, on a ${KIT_UNIT}px spacing unit. The PenguinHarness theme shown here has a ${px}px unit, so you see them a little larger.`}
    </p>
  )
}

/** Which faces a page is set in, with a theme and without (the Tokens page; the Typography page says the same). */
export const facesText = {
  en: "The PenguinHarness theme sets text in MiSans, Chinese too, and code in JetBrains Mono. The kit alone uses Geist, Geist Mono and the system face for Chinese.",
  zh: "PenguinHarness 主题的中英文都用 MiSans，代码用 JetBrains Mono。kit 不加主题时，英文用 Geist，代码用 Geist Mono，中文用系统字体。",
}
