import { Checkbox, Label } from "@prismshadow/penguin-kit"

export default function LabelDemo() {
  return (
    <div className="flex gap-2">
      <Checkbox id="ask-commands" />
      <Label htmlFor="ask-commands">Ask before running commands</Label>
    </div>
  )
}
