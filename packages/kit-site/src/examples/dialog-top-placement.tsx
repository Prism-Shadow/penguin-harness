import {
  Button,
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  Textarea,
} from "@prismshadow/penguin-kit"

export function DialogTopPlacement() {
  return (
    <Dialog>
      <DialogTrigger render={<Button variant="outline" />}>Add a machine</DialogTrigger>
      <DialogContent placement="top" className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Add a machine</DialogTitle>
          <DialogDescription>Sessions can run on it once it is connected.</DialogDescription>
        </DialogHeader>
        <Tabs defaultValue="ssh">
          <TabsList>
            <TabsTrigger value="ssh">From SSH config</TabsTrigger>
            <TabsTrigger value="manual">Enter by hand</TabsTrigger>
          </TabsList>
          <TabsContent value="ssh" className="pt-2">
            <Field>
              <FieldLabel htmlFor="ssh-host">Host</FieldLabel>
              <Input id="ssh-host" defaultValue="build-box" />
            </Field>
          </TabsContent>
          <TabsContent value="manual" className="pt-2">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="manual-name">Name</FieldLabel>
                <Input id="manual-name" defaultValue="Build box" />
              </Field>
              <Field>
                <FieldLabel htmlFor="manual-address">Address</FieldLabel>
                <Input id="manual-address" defaultValue="10.0.4.12" />
              </Field>
              <Field>
                <FieldLabel htmlFor="manual-user">User</FieldLabel>
                <Input id="manual-user" defaultValue="penguin" />
              </Field>
              <Field>
                <FieldLabel htmlFor="manual-note">Note</FieldLabel>
                <Textarea id="manual-note" placeholder="What runs on this machine" />
              </Field>
            </FieldGroup>
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
          <Button>Add</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
