import { AppIcon } from "@prismshadow/penguin-kit"

/** Apps the product ships, by app id: each wears its own crafted drawing. */
const apps = ["models", "plugins", "machines", "usage", "terminal", "use-bento-slides/slides", "multimodal-tools/images", "penguin-support/support"]

export function AppIconDemo() {
  return (
    <div className="grid grid-cols-4 gap-4">
      {apps.map((app) => (
        <AppIcon key={app} app={app} size={56} />
      ))}
    </div>
  )
}
