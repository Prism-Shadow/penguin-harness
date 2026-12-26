import { AppIcon, type AppIconHue } from "@prismshadow/penguin-kit"

/** Apps side by side, each with its name under its icon: the two pictures of a do and a don't. */
export function AppRow({
  apps,
}: {
  apps: readonly { name: string; icon: React.ComponentProps<typeof AppIcon>["mark"]; hue: AppIconHue }[]
}) {
  return (
    <div className="flex flex-wrap items-start justify-center gap-4">
      {apps.map((app) => (
        <div key={app.name} className="flex w-20 flex-col items-center gap-1.5 text-center">
          <AppIcon mark={app.icon} hue={app.hue} size={48} />
          <span className="text-xs leading-snug">{app.name}</span>
        </div>
      ))}
    </div>
  )
}
