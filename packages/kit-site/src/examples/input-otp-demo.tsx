"use client"

import * as React from "react"

import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@prismshadow/penguin-kit"

export function InputOTPDemo() {
  // Controlled: the input-otp library forwards `defaultValue` to its <input> next to `value`.
  const [value, setValue] = React.useState("123456")

  return (
    <InputOTP
      aria-label="One-time code"
      maxLength={6}
      value={value}
      onChange={setValue}
    >
      <InputOTPGroup>
        <InputOTPSlot index={0} />
        <InputOTPSlot index={1} />
        <InputOTPSlot index={2} />
        <InputOTPSlot index={3} />
        <InputOTPSlot index={4} />
        <InputOTPSlot index={5} />
      </InputOTPGroup>
    </InputOTP>
  )
}
