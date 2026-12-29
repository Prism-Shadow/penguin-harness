import * as React from "react"
import { Input as InputPrimitive } from "@base-ui/react/input"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"

function Input({ className, type, value, ...props }: React.ComponentProps<"input">) {
  // A form that empties a field with `undefined`: without this the browser keeps the text.
  const shown = useShown(value, undefined, "")
  return (
    <InputPrimitive
      type={type}
      value={shown}
      data-slot="input"
      className={cn(
        "pk-input w-full min-w-0 outline-none file:inline-flex file:border-0 file:bg-transparent file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      {...props}
    />
  )
}

export { Input }
