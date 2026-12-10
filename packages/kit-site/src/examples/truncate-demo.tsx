import { Truncate } from "@prismshadow/penguin-kit"

import { sessions } from "../blocks/demo-data"

// The files the Field migration changed.
const files = sessions.migrate.files!.map((f) => f.path)

export function TruncateDemo() {
  return (
    <ul className="flex w-full max-w-56 flex-col gap-1.5 font-mono text-xs">
      {files.map((f) => (
        <li key={f} className="flex min-w-0">
          <Truncate position="middle">{f}</Truncate>
        </li>
      ))}
    </ul>
  )
}
