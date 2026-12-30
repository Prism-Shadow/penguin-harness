# Field

A label, a control, a hint and an error, laid out together.

Import from `@prismshadow/penguin-kit`: `Field`, `FieldLabel`, `FieldDescription`, `FieldError`, `FieldGroup`, `FieldLegend`, `FieldSeparator`, `FieldSet`, `FieldContent`, `FieldTitle`, `fieldVariants`.

## Props

- **Field** `orientation?: "horizontal" | "responsive" | "vertical"`
- **FieldLabel** `info?`, `infoSubject?: string`, `optional?: boolean`
- **FieldError** `errors?: ({ message?: string | undefined; } | undefined)[]`
- **FieldLegend** `variant?: "label" | "legend"`, `optional?: boolean`

## Usage

```tsx
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
  FieldTitle,
  Checkbox,
  Input,
  Switch,
} from "@prismshadow/penguin-kit"
```

```tsx
<FieldSet>
  <FieldLegend>Profile</FieldLegend>
  <FieldDescription>People you share a Project with see this.</FieldDescription>
  <FieldGroup>
    <Field>
      <FieldLabel htmlFor="name">Full name</FieldLabel>
      <Input id="name" autoComplete="off" placeholder="Mia Lin" />
      <FieldDescription>Shown in the sidebar.</FieldDescription>
    </Field>
    <Field>
      <FieldLabel htmlFor="username">Username</FieldLabel>
      <Input id="username" autoComplete="off" aria-invalid />
      <FieldError>Choose another username.</FieldError>
    </Field>
    <Field orientation="horizontal">
      <Switch id="run-email" />
      <FieldLabel htmlFor="run-email">Email me when a run finishes</FieldLabel>
    </Field>
  </FieldGroup>
</FieldSet>
```

## Composition

### Field

A single control with label, helper text, and validation.

```text
Field
├── FieldLabel
├── Input / Textarea / Switch / Select
├── FieldDescription
└── FieldError
```

### FieldGroup

Related fields in one group. Use `FieldSeparator` between sections when needed.

```text
FieldGroup
├── Field
│   ├── FieldLabel
│   ├── Input / Textarea / Switch / Select
│   ├── FieldDescription
│   └── FieldError
├── FieldSeparator
└── Field
    ├── FieldLabel
    └── Input / Textarea / Switch / Select
```

### FieldSet

Semantic grouping with a legend and description, usually containing a `FieldGroup`.

```text
FieldSet
├── FieldLegend
├── FieldDescription
└── FieldGroup
    ├── Field
    │   ├── FieldLabel
    │   ├── Input / Textarea / Switch / Select
    │   ├── FieldDescription
    │   └── FieldError
    └── Field
        ├── FieldLabel
        └── Input / Textarea / Switch / Select
```

## A whole example

```tsx
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldSet,
  Textarea,
} from "@prismshadow/penguin-kit"

export default function FieldTextarea() {
  return (
    <FieldSet className="w-full max-w-xs">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="instructions">Project instructions</FieldLabel>
          <Textarea
            id="instructions"
            placeholder="Use pnpm. Run the tests before you commit."
            rows={4}
          />
          <FieldDescription>
            Sent with every session in this Project.
          </FieldDescription>
        </Field>
      </FieldGroup>
    </FieldSet>
  )
}
```
