# Unsaved Changes

A form’s draft beside its stored value, and one question before the edits are lost.

Import from `@prismshadow/penguin-kit`: `UnsavedChangesPrompt`, `useFormDraft`, `useGuardedClose`, `useSaving`, `useUnsavedChanges`.

## Usage

```tsx
import { useState } from "react"
import { Dialog, DialogContent, Input, useFormDraft, useGuardedClose } from "@prismshadow/penguin-kit"

export function AgentDialog({ agent }: { agent: { name: string } }) {
  const [open, setOpen] = useState(false)
  const { draft, patch, scope } = useFormDraft(agent)
  const close = useGuardedClose(() => setOpen(false), scope)
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
      <DialogContent>
        <Input aria-label="Name" value={draft.name} onChange={(event) => patch({ name: event.target.value })} />
      </DialogContent>
    </Dialog>
  )
}
```

Save and Reset take `unchanged={!dirty}`: they are off until there is an edit. A save under way goes beside it, `disabled={busy}`; the button is off while either holds.

Give `close` to Cancel too. After a successful save, close the dialog directly.

`UnsavedChangesPrompt` asks the question. An app mounts it once at its root; a Workbench page has it already and mounts none.

Send the draft inside `save`, and return what the server stored:

```tsx
import { Button, useFormDraft } from "@prismshadow/penguin-kit"

function SaveName({ stored, put }: { stored: string; put: (name: string) => Promise<{ name: string }> }) {
  const form = useFormDraft(stored)
  const save = () => form.save(async (draft) => (await put(draft)).name)
  return (
    <Button unchanged={!form.dirty} onClick={save}>
      Save
    </Button>
  )
}
```

The stored value becomes the draft. What the person typed while the save ran stays, as an edit. If the request fails, nothing changes and `save` throws the error.

## A whole example

```tsx
import { useState } from "react"
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldLabel,
  Input,
  UnsavedChangesPrompt,
  useFormDraft,
  useGuardedClose,
} from "@prismshadow/penguin-kit"

export default function UnsavedChangesDemo() {
  const [open, setOpen] = useState(false)
  const [stored, setStored] = useState("Coder")
  const { draft, setDraft, dirty, scope } = useFormDraft(stored)
  const close = useGuardedClose(() => setOpen(false), scope)
  return (
    <>
      <Dialog open={open} onOpenChange={(next) => (next ? setOpen(true) : close())}>
        <DialogTrigger render={<Button variant="outline" />}>Rename agent</DialogTrigger>
        <DialogContent className="sm:max-w-sm">
          <form
            className="contents"
            onSubmit={(event) => {
              event.preventDefault()
              setStored(draft)
              setOpen(false)
            }}
          >
            <DialogHeader>
              <DialogTitle>Rename agent</DialogTitle>
            </DialogHeader>
            <Field>
              <FieldLabel htmlFor="agent-name">Name</FieldLabel>
              <Input id="agent-name" value={draft} onChange={(event) => setDraft(event.target.value)} />
            </Field>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button type="submit" unchanged={!dirty}>
                Save
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <UnsavedChangesPrompt />
    </>
  )
}
```
