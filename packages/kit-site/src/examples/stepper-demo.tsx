import {
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperTitle,
} from "@prismshadow/penguin-kit"

export function StepperDemo() {
  return (
    <Stepper value={1} className="w-full max-w-lg">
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
