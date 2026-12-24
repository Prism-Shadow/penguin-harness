import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
  CopyButton,
  Field,
  FieldDescription,
  FieldLabel,
  NativeSelect,
  NativeSelectOption,
  Status,
  Truncate,
} from "@prismshadow/penguin-kit"

const workspace = "~/Developer/penguin-harness/packages/kit"
const sessionId = "sess_01HZX8M4Q2K9WZ7RTV3B6N"

/** A value that can't be changed here: text to read and copy, not a greyed-out input. */
function ReadOnlyValue({ label, value, copyLabel }: { label: string; value: string; copyLabel: string }) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium">{label}</span>
      <span className="flex min-w-0 items-center gap-1">
        <Truncate position="middle" className="font-mono text-xs select-text">
          {value}
        </Truncate>
        <CopyButton value={value} size="icon-xs" aria-label={copyLabel} />
      </span>
    </div>
  )
}

// While the session runs, its model can't change: the select is disabled and says why under it.
// What never changes (the workspace, the ID) is plain text with Copy.
export function PatternDisabledReason() {
  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle>Session</CardTitle>
        <CardAction>
          <Status status="running" />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
      <Field data-disabled>
        <FieldLabel htmlFor="session-model">Model</FieldLabel>
        <NativeSelect id="session-model" disabled aria-describedby="session-model-why">
          <NativeSelectOption>Claude Opus 5.5</NativeSelectOption>
          <NativeSelectOption>Claude Sonnet 5</NativeSelectOption>
        </NativeSelect>
        <FieldDescription id="session-model-why" className="break-keep">
          Stop the run to change the model.
        </FieldDescription>
      </Field>
      <ReadOnlyValue label="Workspace" value={workspace} copyLabel="Copy workspace path" />
      <ReadOnlyValue label="Session ID" value={sessionId} copyLabel="Copy session ID" />
      </CardContent>
    </Card>
  )
}
