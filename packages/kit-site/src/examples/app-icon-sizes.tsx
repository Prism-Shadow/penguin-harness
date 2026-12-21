import { AppIcon } from "@prismshadow/penguin-kit"

/** One icon at the sizes it is drawn at; from 28px down, and as a disc, the small drawing. */
export function AppIconSizes() {
  return (
    <div className="flex flex-wrap items-end justify-center gap-5">
      {[56, 40, 24, 20, 16].map((size) => (
        <AppIcon key={size} app="usage" size={size} />
      ))}
      <AppIcon app="usage" size={16} shape="disc" />
    </div>
  )
}
