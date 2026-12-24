# Switch

Turns a setting on or off, and the change takes effect at once.

Import from `@prismshadow/penguin-kit`: `Switch`.

## Props

- **Switch** `id?: string`, `checked?: boolean`, `defaultChecked?: boolean`, `disabled?: boolean`, `inputRef?`, `name?: string`, `form?: string`, `onCheckedChange?`, `readOnly?: boolean`, `required?: boolean`, `value?: string`, `uncheckedValue?: string`, `size?: "default" | "sm"`

## Usage

```tsx
import { Switch } from "@prismshadow/penguin-kit"
```

```tsx
<Switch />
```

On is the stronger of the two at a glance: a solid track far from the surface it sits on, dark in light mode and light in dark mode, with the knob in the opposite tone. Off is quiet: the input fill inside the control edge, and in dark mode only an outline and a knob at half strength. Three CSS variables on the switch adjust it: `--switch-thumb` is the knob’s size, which the track follows, `--switch-on` is the fill of the on track, and `--switch-off` is the edge of the off track.

## A whole example

```tsx
import { Field, FieldLabel, Switch } from "@prismshadow/penguin-kit"

export function SwitchDisabled() {
  return (
    <Field orientation="horizontal" data-disabled className="w-fit">
      <Switch id="switch-disabled-unchecked" disabled />
      <FieldLabel htmlFor="switch-disabled-unchecked">
        Run on gpu-runner (offline)
      </FieldLabel>
    </Field>
  )
}
```
