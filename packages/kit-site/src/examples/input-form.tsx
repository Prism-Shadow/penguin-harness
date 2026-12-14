import { Button } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"

import { monthlyBudget, person, sessionModels } from "../blocks/demo-data"

// Account settings, filled in with the signed-in person's values from the shared demo data.
export function InputForm() {
  const models = sessionModels.map((m) => ({ label: m.name, value: m.id }))
  return (
    <form className="w-full max-w-sm">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="form-name">Name</FieldLabel>
          <Input id="form-name" type="text" defaultValue={person.name} required />
        </Field>
        <Field>
          <FieldLabel htmlFor="form-email">Email</FieldLabel>
          <Input id="form-email" type="email" defaultValue={person.email} />
          <FieldDescription>Run reports go here.</FieldDescription>
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field>
            <FieldLabel htmlFor="form-model">Default model</FieldLabel>
            <Select items={models} defaultValue={models[0].value}>
              <SelectTrigger id="form-model">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {models.map((model) => (
                    <SelectItem key={model.value} value={model.value}>
                      {model.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="form-budget">Monthly budget (USD)</FieldLabel>
            <Input id="form-budget" type="number" min={0} defaultValue={monthlyBudget} />
          </Field>
        </div>
        <FieldDescription>Runs pause when the month’s spend reaches the budget.</FieldDescription>
        <Field orientation="horizontal" className="justify-end">
          <Button type="button" variant="outline">
            Cancel
          </Button>
          <Button type="submit">Save</Button>
        </Field>
      </FieldGroup>
    </form>
  )
}
