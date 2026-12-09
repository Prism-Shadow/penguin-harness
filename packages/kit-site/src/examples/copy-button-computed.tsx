import { CopyButton, toast } from "@prismshadow/penguin-kit"

const usage = { input: 18240, output: 3912, cost: 0.42 }

export default function CopyButtonComputed() {
  return (
    <CopyButton
      variant="outline"
      value={() => `Input ${usage.input} · Output ${usage.output} · $${usage.cost}`}
      onCopyError={() => toast.error("The browser refused to copy. Select the text and copy it by hand.")}
    >
      Copy usage
    </CopyButton>
  )
}
