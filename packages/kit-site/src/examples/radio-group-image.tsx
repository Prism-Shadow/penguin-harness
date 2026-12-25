import { cn, FieldLegend, FieldSet, PictureChoice, PictureChoiceLabel, PictureChoiceMedia, PictureChoices } from "@prismshadow/penguin-kit"

// A small drawing of the app in each theme. Use an <img> (or Image) for a real screenshot.
function Preview({ tone }: { tone: "light" | "dark" }) {
  const dark = tone === "dark"
  return (
    // ui-allow fixed-color: a drawing of the app, the same in light and in dark
    <div className={cn("flex h-full gap-1.5 p-2", dark ? "bg-neutral-900" : "bg-neutral-100")}>
      {/* ui-allow fixed-color: a drawing of the app, the same in light and in dark */}
      <div className={cn("w-1/4", dark ? "bg-neutral-800" : "bg-white")} />
      <div className="flex flex-1 flex-col gap-1.5">
        {/* ui-allow hand-box, fixed-color: a drawing of the app, the same in light and in dark */}
        <div className={cn("h-2 w-2/3", dark ? "bg-neutral-700" : "bg-neutral-300")} />
        {/* ui-allow hand-box, fixed-color: a drawing of the app, the same in light and in dark */}
        <div className={cn("h-2 w-1/2", dark ? "bg-neutral-700" : "bg-neutral-300")} />
        {/* ui-allow hand-box, fixed-color: a drawing of the app, the same in light and in dark */}
        <div className={cn("mt-auto h-4", dark ? "bg-neutral-800" : "bg-white")} />
      </div>
    </div>
  )
}

const options = [
  { value: "light", label: "Light", picture: <Preview tone="light" /> },
  { value: "dark", label: "Dark", picture: <Preview tone="dark" /> },
  {
    value: "system",
    label: "System",
    picture: (
      <div className="grid h-full grid-cols-2">
        <Preview tone="light" />
        <Preview tone="dark" />
      </div>
    ),
  },
]

export function RadioGroupImage() {
  return (
    <FieldSet className="w-full max-w-md">
      <FieldLegend variant="label">Appearance</FieldLegend>
      <PictureChoices defaultValue="system" className="grid-cols-3">
        {options.map((o) => (
          <PictureChoice key={o.value} value={o.value}>
            <PictureChoiceMedia className="aspect-4/3">{o.picture}</PictureChoiceMedia>
            <PictureChoiceLabel>{o.label}</PictureChoiceLabel>
          </PictureChoice>
        ))}
      </PictureChoices>
    </FieldSet>
  )
}
