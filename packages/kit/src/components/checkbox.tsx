"use client"

import { CheckIcon, MinusIcon } from "lucide-react"
import { Checkbox as CheckboxPrimitive } from "@base-ui/react/checkbox"
import { useFollowed } from "../lib/controlled"
import { cn } from "../lib/utils"


function Checkbox(given: CheckboxPrimitive.Root.Props) {
  const { className, ...props } = useFollowed(given, "checked", false)
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        "pk-checkbox peer relative shrink-0 outline-none after:absolute after:-inset-x-3 after:-inset-y-2 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator
        data-slot="checkbox-indicator"
        className="pk-checkbox-indicator grid place-content-center text-current"
      >
        {/* Both glyphs are in the indicator; the recipe shows the dash while the box is
            indeterminate (some of a set selected) and the check otherwise. */}
        <CheckIcon data-slot="checkbox-check" />
        <MinusIcon data-slot="checkbox-dash" />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}

export { Checkbox }
