import { CopyButton } from "@prismshadow/penguin-kit"

export default function CopyButtonLabel() {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <CopyButton value="https://penguin.ooo/s/7f3a9c" variant="outline">
        Copy link
      </CopyButton>
      <CopyButton value="sess_7f3a9c2b8e1d" variant="secondary" size="xs">
        Copy ID
      </CopyButton>
    </div>
  )
}
