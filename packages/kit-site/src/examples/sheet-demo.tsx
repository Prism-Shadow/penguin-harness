import { Button } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import { Label } from "@prismshadow/penguin-kit"
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@prismshadow/penguin-kit"

export default function SheetDemo() {
  return (
    <Sheet>
      <SheetTrigger render={<Button variant="outline" />}>Edit agent</SheetTrigger>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Edit agent</SheetTitle>
        </SheetHeader>
        <div className="grid flex-1 auto-rows-min gap-6 px-4">
          <div className="grid gap-3">
            <Label htmlFor="sheet-demo-name">Name</Label>
            <Input id="sheet-demo-name" defaultValue="Release notes writer" />
          </div>
          <div className="grid gap-3">
            <Label htmlFor="sheet-demo-username">ID</Label>
            <Input id="sheet-demo-username" defaultValue="release-notes" />
          </div>
        </div>
        <SheetFooter>
          <Button type="submit">Save changes</Button>
          <SheetClose render={<Button variant="outline" />}>Close</SheetClose>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}
