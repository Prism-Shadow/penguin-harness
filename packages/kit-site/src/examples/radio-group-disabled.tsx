import { Field, FieldLabel } from "@prismshadow/penguin-kit"
import { RadioGroup, RadioGroupItem } from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export function RadioGroupDisabled() {
  return (
    <RadioGroup defaultValue="local" className="w-fit">
      <Field orientation="horizontal">
        <RadioGroupItem value="local" id="machine-local" />
        <FieldLabel htmlFor="machine-local" className="font-normal">
          This Mac
        </FieldLabel>
      </Field>
      <Field orientation="horizontal">
        <RadioGroupItem value="build-box" id="machine-build-box" />
        <FieldLabel htmlFor="machine-build-box" className="font-normal">
          {machines.buildBox.name}
        </FieldLabel>
      </Field>
      {/* gpu-runner is offline, so nothing can run on it. */}
      <Field orientation="horizontal" data-disabled>
        <RadioGroupItem value="gpu-runner" id="machine-gpu-runner" disabled={!machines.gpuRunner.online} />
        <FieldLabel htmlFor="machine-gpu-runner" className="font-normal">
          gpu-runner (offline)
        </FieldLabel>
      </Field>
    </RadioGroup>
  )
}
