"use client"

import * as React from "react"
import { ChevronDownIcon } from "lucide-react"

import { Button } from "@prismshadow/penguin-kit"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@prismshadow/penguin-kit"
import { Field, FieldGroup, FieldLabel } from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"

import { sessionLimits } from "../blocks/demo-data"

export function CollapsibleSettings() {
  const [isOpen, setIsOpen] = React.useState(false)

  return (
    <Card className="mx-auto w-full max-w-xs" size="sm">
      <CardHeader>
        <CardTitle>Session limits</CardTitle>
        <CardDescription>Leave one empty for no limit.</CardDescription>
      </CardHeader>
      <CardContent>
        <Collapsible open={isOpen} onOpenChange={setIsOpen}>
          <FieldGroup className="grid w-full grid-cols-2 gap-3">
            <Field>
              <FieldLabel htmlFor="limit-budget">Budget ($)</FieldLabel>
              <Input id="limit-budget" inputMode="decimal" defaultValue={String(sessionLimits.budget)} />
            </Field>
            <Field>
              <FieldLabel htmlFor="limit-turns">Turns</FieldLabel>
              <Input id="limit-turns" inputMode="numeric" defaultValue={String(sessionLimits.turns)} />
            </Field>
            <CollapsibleContent className="col-span-full grid grid-cols-subgrid gap-3">
              <Field>
                <FieldLabel htmlFor="limit-timeout">Timeout (min)</FieldLabel>
                <Input id="limit-timeout" inputMode="numeric" defaultValue={String(sessionLimits.timeoutMin)} />
              </Field>
              <Field>
                <FieldLabel htmlFor="limit-tools">Tool calls</FieldLabel>
                <Input id="limit-tools" inputMode="numeric" placeholder="No limit" />
              </Field>
            </CollapsibleContent>
          </FieldGroup>
          <CollapsibleTrigger
            render={<Button variant="ghost" size="sm" className="mt-2 -ml-2" />}
          >
            {isOpen ? "Fewer limits" : "More limits"}
            <ChevronDownIcon
              data-icon="inline-end"
              className="group-data-panel-open/button:rotate-180"
            />
          </CollapsibleTrigger>
        </Collapsible>
      </CardContent>
    </Card>
  )
}
