import { Truncate } from "@prismshadow/penguin-kit"

export function TruncateEnd() {
  return (
    <div className="flex w-full max-w-56 flex-col gap-1.5 text-sm">
      <Truncate>Refactor the auth module and move the token refresh into a hook</Truncate>
      <Truncate position="middle" tail={6} className="text-muted-foreground font-mono text-xs">
        sess_01HZX8M4Q2K9WZ7RTV3B6N
      </Truncate>
    </div>
  )
}
