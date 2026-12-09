import {
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
} from "@prismshadow/penguin-kit"

export function StepperError() {
  return (
    <Stepper value={2} orientation="vertical" className="w-full max-w-xs">
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Build</StepperTitle>
        </StepperContent>
      </StepperItem>
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Test</StepperTitle>
        </StepperContent>
      </StepperItem>
      <StepperItem status="error">
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Publish</StepperTitle>
          <StepperDescription>The registry refused the token. Sign in again and retry.</StepperDescription>
        </StepperContent>
      </StepperItem>
    </Stepper>
  )
}
