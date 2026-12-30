# Password Input

A password field with a button that shows and hides what was typed.

Import from `@prismshadow/penguin-kit`: `PasswordInput`.

## Props

- **PasswordInput** `visible?: boolean`, `defaultVisible?: boolean`, `onVisibleChange?: (visible: boolean) => void`

## Usage

```tsx
import { PasswordInput } from "@prismshadow/penguin-kit"
```

```tsx
<PasswordInput id="password" autoComplete="current-password" />
```

The eye button is named “Show password” or “Hide password” and keeps focus in the field, so people can check what they typed and keep typing.

Props and `ref` go to the `<input>`, so label it with a [Field](field.md) as usual. On a sign-up or change-password form, pass `autoComplete="new-password"`. For a secret that is no login, such as an API key, pass `autoComplete="off"`: browsers and password managers then leave the field empty.

## A whole example

```tsx
import { Field, FieldLabel, PasswordInput } from "@prismshadow/penguin-kit"

export default function PasswordInputDemo() {
  return (
    <Field className="max-w-xs">
      <FieldLabel htmlFor="password-demo">Password</FieldLabel>
      <PasswordInput id="password-demo" defaultValue="correct-horse-battery" />
    </Field>
  )
}
```
