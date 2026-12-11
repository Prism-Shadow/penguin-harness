import {
  Field,
  FieldLabel,
  NumberInput,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  NumberInputInput,
  NumberInputUnit,
} from "@prismshadow/penguin-kit"

import { monthlyBudget, monthlyBudgetRange, outputTokens } from "../blocks/demo-data"

export default function NumberInputUnitDemo() {
  return (
    <div className="flex w-full max-w-xs flex-col gap-6">
      <Field>
        <FieldLabel htmlFor="max-tokens">Max output tokens</FieldLabel>
        <NumberInput defaultValue={outputTokens.default} min={0} max={outputTokens.max} step={outputTokens.step}>
          <NumberInputGroup>
            <NumberInputInput id="max-tokens" />
            <NumberInputUnit>tokens</NumberInputUnit>
            <NumberInputDecrement />
            <NumberInputIncrement />
          </NumberInputGroup>
        </NumberInput>
      </Field>
      <Field>
        <FieldLabel htmlFor="budget">Monthly budget</FieldLabel>
        <NumberInput defaultValue={monthlyBudget} min={0} step={monthlyBudgetRange.step} format={{ style: "currency", currency: "USD", maximumFractionDigits: 0 }} aria-label="Monthly budget" />
      </Field>
    </div>
  )
}
