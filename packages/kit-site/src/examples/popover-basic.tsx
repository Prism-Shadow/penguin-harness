import { Button } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

export function PopoverBasic() {
  return (
    <>
      <Popover>
        <PopoverTrigger render={<Button variant="outline" className="w-fit" />}>
          Budget
        </PopoverTrigger>
        <PopoverContent align="start">
          <PopoverHeader>
            <PopoverTitle>$3.20 of $5.00 used</PopoverTitle>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
    </>
  )
}
