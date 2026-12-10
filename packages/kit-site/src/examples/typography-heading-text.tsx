import { Heading, InlineCode, Text } from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

const all = Object.values(machines)
const offline = all.filter((m) => !m.online).length

export function TypographyHeadingText() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <Heading level={3}>Machines</Heading>
      <Text variant="lead">{`${offline} of ${all.length} offline`}</Text>
      <Text>
        Each machine runs its own agent host. Connect one with{" "}
        <InlineCode>penguin connect</InlineCode> and it appears here.
      </Text>
      <Text variant="muted">gpu-runner was last seen 2 days ago.</Text>
      <Text variant="caption">A session can’t start on a machine that is offline.</Text>
    </div>
  )
}
