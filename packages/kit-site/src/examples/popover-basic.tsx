import { Button } from "@prismshadow/penguin-kit"
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@prismshadow/penguin-kit"

import { sessionBudget, sessionCost, sessions, usd } from "../blocks/demo-data"

// Migrate settings forms to Field, the costliest session, against the per-session budget.
const spent = sessionCost(sessions.migrate)

export function PopoverBasic() {
  return (
    <>
      <Popover>
        <PopoverTrigger render={<Button variant="outline" className="w-fit" />}>
          Session limits
        </PopoverTrigger>
        <PopoverContent align="start">
          <PopoverHeader>
            <PopoverTitle>{`${usd(spent)} of ${usd(sessionBudget.cost)} used`}</PopoverTitle>
            <PopoverDescription>
              {`The session pauses at ${usd(sessionBudget.cost)} or ${sessionBudget.tokens.toLocaleString("en-US")} tokens, whichever comes first.`}
            </PopoverDescription>
          </PopoverHeader>
        </PopoverContent>
      </Popover>
    </>
  )
}
