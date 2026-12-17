import { cn, Field, FieldLabel, FieldLegend, FieldSet, FieldTitle, RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

// A small drawing of the app in each theme. Use an <img> (or Image) for a real screenshot.
function Preview({ tone }: { tone: "light" | "dark" }) {
  const dark = tone === "dark"
  return (
    <div className={cn("flex h-full gap-1.5 p-2", dark ? "bg-neutral-900" : "bg-neutral-100")}>
      <div className={cn("w-1/4 rounded-sm", dark ? "bg-neutral-800" : "bg-white")} />
      <div className="flex flex-1 flex-col gap-1.5">
        <div className={cn("h-2 w-2/3 rounded-full", dark ? "bg-neutral-700" : "bg-neutral-300")} />
        <div className={cn("h-2 w-1/2 rounded-full", dark ? "bg-neutral-700" : "bg-neutral-300")} />
        <div className={cn("mt-auto h-4 rounded-sm", dark ? "bg-neutral-800" : "bg-white")} />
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
      <RadioGroup defaultValue="system" className="grid grid-cols-3 gap-3">
        {options.map((o) => (
          <FieldLabel key={o.value} htmlFor={`appearance-${o.value}`} className="overflow-hidden">
            <Field className="gap-0 p-0!">
              {/* The picture is decoration: the title names the choice. */}
              <div aria-hidden className="aspect-[4/3] border-b">
                {o.picture}
              </div>
              <div className="flex items-center gap-2 px-3 py-2">
                <RadioGroupItem value={o.value} id={`appearance-${o.value}`} />
                <FieldTitle>{o.label}</FieldTitle>
              </div>
            </Field>
          </FieldLabel>
        ))}
      </RadioGroup>
    </FieldSet>
  )
}
