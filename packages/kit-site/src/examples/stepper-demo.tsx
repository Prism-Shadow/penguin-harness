"use client"

import {
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  useIsMobile,
} from "@prismshadow/penguin-kit"

export function StepperDemo() {
  // A horizontal stepper keeps only the current step's title when it is narrow; on a phone, stand
  // it up so every step keeps its name.
  const mobile = useIsMobile()
  return (
    <Stepper value={1} orientation={mobile ? "vertical" : "horizontal"} className="w-full max-w-lg">
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Connect</StepperTitle>
        </StepperContent>
      </StepperItem>
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Install</StepperTitle>
        </StepperContent>
      </StepperItem>
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Choose a model</StepperTitle>
        </StepperContent>
      </StepperItem>
    </Stepper>
  )
}
