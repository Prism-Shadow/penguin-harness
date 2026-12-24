# App Title Row

The title and the buttons of an app’s page, on the window’s top row where there is one.

Import from `@prismshadow/penguin-kit`: `AppTitleRow`.

## Props

- **AppTitleRow** `title: string`, `status?: string`, `back?: AppTitleRowAction`, `buttons?: readonly AppTitleRowButton[]`, `disabled?: boolean`

## Usage

```tsx
import { AppTitleRow, toast } from "@prismshadow/penguin-kit"
```

```tsx
<AppTitleRow
  title="Fourth quarter plan"
  status="Saved"
  back={{ id: "all", label: "All decks", onPress: () => history.back() }}
  buttons={[
    {
      id: "file",
      label: "File",
      menu: [[{ id: "save", label: "Save", shortcut: "⌘S", onPress: () => toast("Saved") }]],
    },
    { id: "present", label: "Present", icon: "play", primary: true, onPress: () => toast("Present") },
  ]}
/>
```

Put it first on the page, once. Give the page no header of its own beside it.

## A whole example

```tsx
import * as React from "react"

import { AppTitleRow, toast } from "@prismshadow/penguin-kit"

export function AppTitleRowDemo() {
  const [panel, setPanel] = React.useState(true)
  return (
    <div className="w-full max-w-2xl overflow-hidden rounded-xl border">
      <AppTitleRow
        title="Session list plan"
        status="Saved"
        back={{ id: "all", label: "All documents", onPress: () => toast("All documents") }}
        buttons={[
          {
            id: "file",
            label: "File",
            menu: [
              [{ id: "save", label: "Save", shortcut: "⌘S", onPress: () => toast.success("Saved") }],
              [{ id: "history", label: "Version history", onPress: () => toast("Version history") }],
            ],
          },
          {
            id: "chat",
            label: "AI chat",
            icon: "panel",
            pressed: panel,
            hint: panel ? "Hide the AI chat" : "Show the AI chat",
            onPress: () => setPanel(!panel),
          },
          { id: "present", label: "Present", icon: "play", primary: true, onPress: () => toast("Present") },
        ]}
      />
    </div>
  )
}
```
