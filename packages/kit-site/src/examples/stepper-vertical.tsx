import {
  Stepper,
  StepperContent,
  StepperDescription,
  StepperIndicator,
  StepperItem,
  StepperTitle,
} from "@prismshadow/penguin-kit"

const steps = [
  { title: "Check the machine", description: "macOS 27, 12 cores, 64 GB." },
  { title: "Download the runtime", description: "84.2 MB of 120 MB." },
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
