import { Checkbox } from "@prismshadow/penguin-kit"
import { Label } from "@prismshadow/penguin-kit"

export default function LabelDemo() {
  return (
    <div className="flex gap-2">
      <Checkbox id="terms" />
      <Label htmlFor="terms">Accept terms and conditions</Label>
    </div>
  )
}
