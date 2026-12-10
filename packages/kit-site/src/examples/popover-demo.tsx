import { Button } from "@prismshadow/penguin-kit";
import { Input } from "@prismshadow/penguin-kit";
import { Label } from "@prismshadow/penguin-kit";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit";

import { sessionBudget, usd } from "../blocks/demo-data";

export default function PopoverDemo() {
  return (
    // Open at rest: the stage leaves room below the trigger for the popup.
    <div className="flex h-64 w-full items-start justify-center">
      <Popover defaultOpen>
        <PopoverTrigger render={<Button variant="outline" />}>Budget</PopoverTrigger>
        <PopoverContent className="w-80" initialFocus={false}>
          <div className="grid gap-4">
            <PopoverHeader>
              <PopoverTitle>Session budget</PopoverTitle>
            </PopoverHeader>
            <div className="grid gap-2">
              <div className="grid grid-cols-3 items-center gap-4">
                <Label htmlFor="budget-tokens">Tokens</Label>
                <Input id="budget-tokens" defaultValue={sessionBudget.tokens.toLocaleString("en-US")} className="col-span-2 h-8" />
              </div>
              <div className="grid grid-cols-3 items-center gap-4">
                <Label htmlFor="budget-cost">Cost</Label>
                <Input id="budget-cost" defaultValue={usd(sessionBudget.cost)} className="col-span-2 h-8" />
              </div>
              <div className="grid grid-cols-3 items-center gap-4">
                <Label htmlFor="budget-warn">Warn at</Label>
                <Input id="budget-warn" defaultValue={`${sessionBudget.warnPercent}%`} className="col-span-2 h-8" />
              </div>
              <div className="grid grid-cols-3 items-center gap-4">
                <Label htmlFor="budget-reached">At limit</Label>
                <Input id="budget-reached" defaultValue="Pause" className="col-span-2 h-8" />
              </div>
            </div>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
