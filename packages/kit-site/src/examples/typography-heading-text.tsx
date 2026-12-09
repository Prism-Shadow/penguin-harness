import { Heading, InlineCode, Text } from "@prismshadow/penguin-kit"

export function TypographyHeadingText() {
  return (
    <div className="flex w-full max-w-xl flex-col gap-3">
      <Heading level={3}>Machines</Heading>
      <Text variant="lead">Where your agents run.</Text>
      <Text>
        Each machine runs its own agent host. Connect one with{" "}
        <InlineCode>penguin connect</InlineCode> and it appears here.
      </Text>
      <Text variant="muted">Last checked 2 minutes ago.</Text>
      <Text variant="caption">Machines that stay offline for 30 days are removed.</Text>
    </div>
  )
}
