import { Textarea } from "@prismshadow/penguin-kit"

export default function TextareaCode() {
  return (
    <Textarea
      variant="code"
      className="max-w-xs"
      aria-label="Allowed commands"
      defaultValue={`{\n  "allow": ["git status", "pnpm test"]\n}`}
    />
  )
}
