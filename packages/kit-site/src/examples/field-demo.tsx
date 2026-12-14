import { Button } from "@prismshadow/penguin-kit"
import { Checkbox } from "@prismshadow/penguin-kit"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSeparator,
  FieldSet,
} from "@prismshadow/penguin-kit"
import { Input } from "@prismshadow/penguin-kit"
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

import { nameLimits, newMachine } from "../blocks/demo-data"

const shells = [
  { label: "zsh", value: "zsh" },
  { label: "bash", value: "bash" },
  { label: "fish", value: "fish" },
]

const arches = [
  { label: "arm64", value: "arm64" },
  { label: "x86_64", value: "x86_64" },
]

export default function FieldDemo() {
  return (
    <div className="w-full max-w-md">
      <form>
        <FieldGroup>
          <FieldSet>
            <FieldLegend>New machine</FieldLegend>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="machine-name">Name</FieldLabel>
                <Input id="machine-name" placeholder={newMachine.name} required />
                <FieldDescription>{`${nameLimits.machine.min}–${nameLimits.machine.max} characters; shown in the sidebar`}</FieldDescription>
              </Field>
              <Field>
                <FieldLabel htmlFor="machine-host">Address</FieldLabel>
                <Input id="machine-host" placeholder={`${newMachine.user}@${newMachine.address}`} required />
                <FieldDescription>
                  <code className="font-mono">user@host</code> or an SSH config alias
                </FieldDescription>
              </Field>
              <div className="grid grid-cols-3 gap-4">
                <Field>
                  <FieldLabel htmlFor="machine-port">Port</FieldLabel>
                  <Input id="machine-port" inputMode="numeric" defaultValue={String(newMachine.port)} />
                </Field>
                <Field>
                  <FieldLabel htmlFor="machine-shell">Shell</FieldLabel>
                  <Select items={shells} defaultValue="zsh">
                    <SelectTrigger id="machine-shell">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {shells.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
                <Field>
                  <FieldLabel htmlFor="machine-arch">Architecture</FieldLabel>
                  <Select items={arches} defaultValue="arm64">
                    <SelectTrigger id="machine-arch">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        {arches.map((item) => (
                          <SelectItem key={item.value} value={item.value}>
                            {item.label}
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                </Field>
              </div>
            </FieldGroup>
          </FieldSet>
          <FieldSeparator />
          <FieldSet>
            <FieldLegend>Access</FieldLegend>
            <FieldGroup>
              <Field orientation="horizontal">
                <Checkbox id="machine-ask" defaultChecked />
                <FieldLabel htmlFor="machine-ask" className="font-normal">
                  Ask before running commands
                </FieldLabel>
              </Field>
            </FieldGroup>
          </FieldSet>
          <FieldSet>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="machine-notes">Notes</FieldLabel>
                <Textarea
                  id="machine-notes"
                  placeholder="Who owns it and what it’s for"
                  className="resize-none"
                />
              </Field>
            </FieldGroup>
          </FieldSet>
          <Field orientation="horizontal" className="justify-end">
            <Button variant="outline" type="button">
              Cancel
            </Button>
            <Button type="submit">Add machine</Button>
          </Field>
        </FieldGroup>
      </form>
    </div>
  )
}
