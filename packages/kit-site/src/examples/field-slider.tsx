"use client"

import * as React from "react"

import {
  Field,
  FieldDescription,
  FieldTitle,
} from "@prismshadow/penguin-kit"
import { Slider } from "@prismshadow/penguin-kit"

import { monthlyBudget, monthlyBudgetRange } from "../blocks/demo-data"

export default function FieldSlider() {
  const [value, setValue] = React.useState([monthlyBudget])

  return (
    <Field className="w-full max-w-xs">
      <FieldTitle id="field-slider-budget">
        Monthly budget <span className="ms-auto font-normal tabular-nums">${value[0]}</span>
      </FieldTitle>
      <FieldDescription>Runs pause when spend reaches it.</FieldDescription>
      <Slider
        value={value}
        onValueChange={(value) => setValue(value as [number])}
        max={monthlyBudgetRange.max}
        min={0}
        step={monthlyBudgetRange.step}
        className="mt-2 w-full"
        aria-labelledby="field-slider-budget"
      />
    </Field>
  )
}
