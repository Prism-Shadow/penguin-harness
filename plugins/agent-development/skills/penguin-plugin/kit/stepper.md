# Stepper

The steps of a process and where it stands.

Import from `@prismshadow/penguin-kit`: `Stepper`, `StepperItem`, `StepperIndicator`, `StepperContent`, `StepperTitle`, `StepperDescription`, `stepperVariants`.

## Props

- **Stepper** `orientation?: "horizontal" | "vertical"`, `value?: number`
- **StepperItem** `status?: "complete" | "current" | "error" | "upcoming"`

## Usage

```tsx
import {
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperTitle,
} from "@prismshadow/penguin-kit"
```

```tsx
<Stepper value={1}>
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
</Stepper>
```

## Composition

```text
Stepper
└── StepperItem
    ├── StepperIndicator
    └── StepperContent
        ├── StepperTitle
        └── StepperDescription
```

## A whole example

```tsx
import {
  Stepper,
  StepperContent,
  StepperIndicator,
  StepperItem,
  StepperTitle,
  useIsMobile,
} from "@prismshadow/penguin-kit"

export function StepperDemo() {
  // Connecting a machine by its address, at the second step.
  // A horizontal stepper keeps only the current step's title when it is narrow; on a phone, stand
  // it up so every step keeps its name.
  const mobile = useIsMobile()
  return (
    <Stepper value={1} orientation={mobile ? "vertical" : "horizontal"} className="w-full max-w-lg">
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
      <StepperItem>
        <StepperIndicator />
        <StepperContent>
          <StepperTitle>Connect</StepperTitle>
        </StepperContent>
      </StepperItem>
    </Stepper>
  )
}
```
