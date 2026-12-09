import { Button } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import { Label } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

export default function PopoverDemo() {
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" />}>
        Budget
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <div className="grid gap-4">
          <PopoverHeader>
            <PopoverTitle>Session budget</PopoverTitle>
          </PopoverHeader>
          <div className="grid gap-2">
            <div className="grid grid-cols-3 items-center gap-4">
              <Label htmlFor="budget-tokens">Tokens</Label>
              <Input
                id="budget-tokens"
                defaultValue="200,000"
                className="col-span-2 h-8"
              />
            </div>
            <div className="grid grid-cols-3 items-center gap-4">
              <Label htmlFor="budget-cost">Cost</Label>
              <Input
                id="budget-cost"
                defaultValue="$5.00"
                className="col-span-2 h-8"
              />
            </div>
            <div className="grid grid-cols-3 items-center gap-4">
              <Label htmlFor="budget-warn">Warn at</Label>
              <Input
                id="budget-warn"
                defaultValue="80%"
                className="col-span-2 h-8"
              />
            </div>
            <div className="grid grid-cols-3 items-center gap-4">
              <Label htmlFor="budget-reached">When reached</Label>
              <Input
                id="budget-reached"
                defaultValue="Pause"
                className="col-span-2 h-8"
              />
            </div>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  )
}
