import {
  Button,
  Field,
  FieldGroup,
  FieldLabel,
  Input,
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
            <FieldGroup className="grid grid-cols-2">
              <Field>
                <FieldLabel htmlFor="budget-tokens">Tokens</FieldLabel>
                <Input id="budget-tokens" defaultValue={sessionBudget.tokens.toLocaleString("en-US")} />
              </Field>
              <Field>
                <FieldLabel htmlFor="budget-cost">Cost</FieldLabel>
                <Input id="budget-cost" defaultValue={usd(sessionBudget.cost)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="budget-warn">Warn at</FieldLabel>
                <Input id="budget-warn" defaultValue={`${sessionBudget.warnPercent}%`} />
              </Field>
              <Field>
                <FieldLabel htmlFor="budget-reached">At limit</FieldLabel>
                <Input id="budget-reached" defaultValue="Pause" />
              </Field>
            </FieldGroup>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  );
}
