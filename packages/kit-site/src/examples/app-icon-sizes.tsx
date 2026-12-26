import { AppIcon } from "@prismshadow/penguin-kit"

/** One drawing at the sizes it is shown at. */
export function AppIconSizes() {
  return (
    <div className="flex flex-wrap items-end justify-center gap-5">
      {[56, 40, 24, 20, 16].map((size) => (
        <AppIcon key={size} app="usage" size={size} />
      ))}
    </div>
  )
}
