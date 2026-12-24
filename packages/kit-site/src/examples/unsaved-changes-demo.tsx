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
