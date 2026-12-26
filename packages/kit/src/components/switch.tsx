"use client"

import { Switch as SwitchPrimitive } from "@base-ui/react/switch"
import { useFollowed } from "../lib/controlled"
import { cn } from "../lib/utils"

function Switch(given: SwitchPrimitive.Root.Props & {
  size?: "sm" | "default"
}) {
  const { className, size = "default", ...props } = useFollowed(given, "checked", false)
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      className={cn(
        "pk-switch peer group/switch relative inline-flex items-center outline-none after:absolute after:-inset-2 data-[size=sm]:after:-inset-x-1 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pk-switch-thumb pointer-events-none block ring-0"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
