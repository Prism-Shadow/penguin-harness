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
          <StepperTitle>Enter the address</StepperTitle>
        </StepperContent>
      </StepperItem>
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Choose a name</StepperTitle>
        </StepperContent>
      </StepperItem>
      <StepperItem status="error">
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Connect</StepperTitle>
          <StepperDescription>gpu-runner is offline. It was last seen 2 days ago.</StepperDescription>
        </StepperContent>
      </StepperItem>
    </Stepper>
  )
}
