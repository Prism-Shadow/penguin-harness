import { Status } from "@prismshadow/penguin-kit"

export function StatusDemo() {
  return (
    <div className="flex flex-col gap-2">
      <Status status="running" />
      <Status status="pending">Waiting for approval</Status>
      <Status status="success">Installed</Status>
      <Status status="warning">Update available</Status>
      <Status status="error">Failed to start</Status>
      <Status status="stopped" />
      <Status status="idle" />
    </div>
  )
}
