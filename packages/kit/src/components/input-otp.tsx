"use client"

import { MinusIcon } from "lucide-react"
import * as React from "react"
import { useShown } from "../lib/controlled"
import { cn } from "../lib/utils"
import { OTPInput, OTPInputContext } from "input-otp"


function InputOTP({
  className,
  containerClassName,
  value: valueProp,
  defaultValue,
  onChange,
  ...props
}: React.ComponentProps<typeof OTPInput> & {
  containerClassName?: string
}) {
  // input-otp forwards both value and defaultValue to its <input>, which React reports as an
  // error. Uncontrolled use keeps the value here, so the input only ever gets `value`.
  const [inner, setInner] = React.useState(() =>
    defaultValue == null ? "" : String(defaultValue)
  )
  const value = useShown(valueProp ?? undefined, inner, defaultValue == null ? "" : String(defaultValue))
  return (
    <OTPInput
      data-slot="input-otp"
      containerClassName={cn(
        "pk-input-otp flex items-center has-disabled:opacity-50",
        containerClassName
      )}
      spellCheck={false}
      className={cn(
        "pk-input-otp-input disabled:cursor-not-allowed",
        className
      )}
      {...props}
      value={value}
      onChange={(next: string) => {
        if (valueProp == null) setInner(next)
        onChange?.(next)
      }}
    />
  )
}

function InputOTPGroup({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-group"
      className={cn("pk-input-otp-group flex items-center", className)}
      {...props}
    />
  )
}

function InputOTPSlot({
  index,
  className,
  ...props
}: React.ComponentProps<"div"> & {
  index: number
}) {
  const inputOTPContext = React.useContext(OTPInputContext)
  const { char, hasFakeCaret, isActive } = inputOTPContext?.slots[index] ?? {}

  return (
    <div
      data-slot="input-otp-slot"
      data-active={isActive}
      className={cn(
        "pk-input-otp-slot relative flex items-center justify-center data-[active=true]:z-10",
        className
      )}
      {...props}
    >
      {char}
      {hasFakeCaret && (
        <div className="pk-input-otp-caret pointer-events-none absolute inset-0 flex items-center justify-center">
          <div className="pk-input-otp-caret-line" />
        </div>
      )}
    </div>
  )
}

function InputOTPSeparator({ ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="input-otp-separator"
      className="pk-input-otp-separator flex items-center"
      role="separator"
      {...props}
    >
      <MinusIcon />
    </div>
  )
}

export { InputOTP, InputOTPGroup, InputOTPSlot, InputOTPSeparator }
