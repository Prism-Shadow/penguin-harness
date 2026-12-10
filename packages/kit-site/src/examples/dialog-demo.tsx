import { Button } from "@prismshadow/penguin-kit"
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@prismshadow/penguin-kit"
import { Field, FieldGroup } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import { Label } from "@prismshadow/penguin-kit"

import { agentList } from "../blocks/demo-data"

export function DialogDemo() {
  return (
    <Dialog>
      <form>
        <DialogTrigger render={<Button variant="outline" />}>
          Edit agent
        </DialogTrigger>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Edit agent</DialogTitle>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <Label htmlFor="name-1">Name</Label>
              <Input id="name-1" name="name" defaultValue="Coder" />
            </Field>
            <Field>
              <Label htmlFor="username-1">ID</Label>
              <Input id="username-1" name="username" defaultValue={agentList[0].name.toLowerCase()} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <DialogClose render={<Button variant="outline" />}>
              Cancel
            </DialogClose>
            <Button type="submit">Save changes</Button>
          </DialogFooter>
        </DialogContent>
      </form>
    </Dialog>
  )
}
