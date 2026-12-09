import {
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

export function RadioFields() {
  return (
    <FieldGroup>
      <FieldSet>
        <FieldLegend variant="label">Approvals</FieldLegend>
        <RadioGroup defaultValue="ask">
          <Field orientation="horizontal">
            <RadioGroupItem value="ask" id="radio-ask" />
            <FieldLabel htmlFor="radio-ask" className="font-normal">
              Ask every time
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="edits" id="radio-edits" />
            <FieldLabel htmlFor="radio-edits" className="font-normal">
              Allow file edits
            </FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="all" id="radio-all" />
            <FieldLabel htmlFor="radio-all" className="font-normal">
              Allow everything in the project
            </FieldLabel>
          </Field>
        </RadioGroup>
      </FieldSet>
      <FieldSet>
        <FieldLegend variant="label">Reasoning effort</FieldLegend>
        <RadioGroup>
          <Field orientation="horizontal">
            <RadioGroupItem value="high" id="effort-high" />
            <FieldLabel htmlFor="effort-high">High</FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="medium" id="effort-medium" />
            <FieldLabel htmlFor="effort-medium">Medium</FieldLabel>
          </Field>
          <Field orientation="horizontal">
            <RadioGroupItem value="low" id="effort-low" />
            <FieldLabel htmlFor="effort-low">Low</FieldLabel>
          </Field>
        </RadioGroup>
      </FieldSet>
      <RadioGroup className="gap-6">
        <Field orientation="horizontal">
          <RadioGroupItem value="option1" id="radio-content-1" />
          <FieldContent>
            <FieldLabel htmlFor="radio-content-1">Approve with Touch ID</FieldLabel>
            <FieldDescription>Your fingerprint never leaves this Mac.</FieldDescription>
          </FieldContent>
        </Field>
        <Field orientation="horizontal">
          <RadioGroupItem value="option2" id="radio-content-2" />
          <FieldContent>
            <FieldLabel htmlFor="radio-content-2">
              Approve with Touch ID, and skip the prompt for commands you
              allowed before
            </FieldLabel>
          </FieldContent>
        </Field>
      </RadioGroup>
      <RadioGroup className="gap-3">
        <FieldLabel htmlFor="radio-title-1">
          <Field orientation="horizontal">
            <RadioGroupItem value="title1" id="radio-title-1" />
            <FieldContent>
              <FieldTitle>Run on this Mac</FieldTitle>
            </FieldContent>
          </Field>
        </FieldLabel>
        <FieldLabel htmlFor="radio-title-2">
          <Field orientation="horizontal">
            <RadioGroupItem value="title2" id="radio-title-2" />
            <FieldContent>
              <FieldTitle>
                Run on build-box-02, the shared build machine, when this Mac
                is busy
              </FieldTitle>
            </FieldContent>
          </Field>
        </FieldLabel>
      </RadioGroup>
      <FieldSet>
        <FieldLegend variant="label">Default model</FieldLegend>
        <RadioGroup>
          <Field data-invalid orientation="horizontal">
            <RadioGroupItem
              value="invalid1"
              id="radio-invalid-1"
              aria-invalid
            />
            <FieldLabel htmlFor="radio-invalid-1">Claude Opus</FieldLabel>
          </Field>
          <Field data-invalid orientation="horizontal">
            <RadioGroupItem
              value="invalid2"
              id="radio-invalid-2"
              aria-invalid
            />
            <FieldLabel htmlFor="radio-invalid-2">Claude Sonnet</FieldLabel>
          </Field>
        </RadioGroup>
        <FieldError>Pick a model.</FieldError>
      </FieldSet>
      <FieldSet>
        <FieldLegend variant="label">Machine</FieldLegend>
        <RadioGroup disabled>
          <Field data-disabled orientation="horizontal">
            <RadioGroupItem value="disabled1" id="radio-disabled-1" disabled />
            <FieldLabel htmlFor="radio-disabled-1">
              This Mac
            </FieldLabel>
          </Field>
          <Field data-disabled orientation="horizontal">
            <RadioGroupItem value="disabled2" id="radio-disabled-2" disabled />
            <FieldLabel htmlFor="radio-disabled-2">
              build-box-02 (offline)
            </FieldLabel>
          </Field>
        </RadioGroup>
      </FieldSet>
    </FieldGroup>
  )
}
