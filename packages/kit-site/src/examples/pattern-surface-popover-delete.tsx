import { Button, Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "@prismshadow/penguin-kit"

export function PatternSurfacePopoverDelete() {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>Delete session</PopoverTrigger>
      <PopoverContent className="w-64">
        <PopoverHeader>
          <PopoverTitle>Delete “Refactor auth”?</PopoverTitle>
          <PopoverDescription>This can't be undone.</PopoverDescription>
        </PopoverHeader>
        <Button variant="destructive" size="sm" className="self-start">
          Delete
        </Button>
      </PopoverContent>
    </Popover>
  )
}
