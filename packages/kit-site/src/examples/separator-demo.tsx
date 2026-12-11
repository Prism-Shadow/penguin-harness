import { Separator } from "@prismshadow/penguin-kit"

export default function SeparatorDemo() {
  return (
    <div className="flex max-w-sm flex-col gap-4 text-sm">
      <div className="flex flex-col gap-1.5">
        <div className="leading-none font-medium">Penguin Kit</div>
        <div className="text-muted-foreground">
          Base UI components with the shadcn/ui API
        </div>
      </div>
      <Separator />
      <div>
        One style sheet sets the look, so a theme can change shape and density,
        not only color.
      </div>
    </div>
  )
}
