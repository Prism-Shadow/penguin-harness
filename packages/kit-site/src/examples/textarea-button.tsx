import { Button } from "@prismshadow/penguin-kit"
import { Textarea } from "@prismshadow/penguin-kit"

export function TextareaButton() {
  return (
    <div className="grid w-full gap-2">
      <Textarea placeholder="Type your message here." />
      <Button>Send message</Button>
    </div>
  )
}
