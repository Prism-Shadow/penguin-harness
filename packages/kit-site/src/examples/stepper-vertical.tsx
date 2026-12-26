import {
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
} from "@prismshadow/penguin-kit"

// Setting up build-box-03, the machine the setup forms add next: its runtime is downloading.
const steps = [
  { title: "Check the machine", description: "build-box-03 at 10.0.4.12" },
  { title: "Download the runtime", description: "PenguinHarness 0.2.19" },
  { title: "Start the service" },
  { title: "Choose a default model" },
]

export function StepperVertical() {
  return (
    <Stepper value={1} orientation="vertical" className="w-full max-w-xs">
      {steps.map((step) => (
        <StepperItem key={step.title}>
          <StepperIndicator />
          <StepperContent>
            <StepperTitle>{step.title}</StepperTitle>
            {step.description ? <StepperDescription>{step.description}</StepperDescription> : null}
          </StepperContent>
        </StepperItem>
      ))}
    </Stepper>
  )
}
