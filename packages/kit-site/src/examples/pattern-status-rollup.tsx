import {
  Item,
  ItemContent,
  ItemGroup,
  ItemTitle,
  type RunStatus,
  Section,
  SectionAction,
  SectionContent,
  SectionHeader,
  SectionTitle,
  Status,
} from "@prismshadow/penguin-kit"

// demo-data's sessions, one in each state: running, waiting, failed, done.
const sessions: { name: string; status: RunStatus; word: string }[] = [
  { name: "Migrate settings forms to Field", status: "running", word: "Running" },
  { name: "Fix flaky e2e in session list", status: "pending", word: "Waiting for approval" },
  { name: "Bump Base UI to 1.6", status: "error", word: "Failed" },
  { name: "Draft release notes for 0.3", status: "success", word: "Done" },
]

// The most urgent state first: a group shows the first of these that any of its sessions is in.
const urgency: RunStatus[] = ["pending", "error", "warning", "running", "stopped", "success", "idle"]

export function PatternStatusRollup() {
  const top = urgency.find((s) => sessions.some((x) => x.status === s)) ?? "idle"
  const count = sessions.filter((s) => s.status === top).length
  return (
    <Section className="w-full max-w-sm">
      <SectionHeader>
        <SectionTitle>Chats</SectionTitle>
        <SectionAction>
          <Status status={top}>{top === "pending" ? `${count} waiting for approval` : undefined}</Status>
        </SectionAction>
      </SectionHeader>
      <SectionContent>
        <ItemGroup className="gap-0">
          {sessions.map((s) => (
            <Item key={s.name} size="sm">
              <ItemContent>
                <ItemTitle>{s.name}</ItemTitle>
              </ItemContent>
              <Status status={s.status}>{s.word}</Status>
            </Item>
          ))}
        </ItemGroup>
      </SectionContent>
    </Section>
  )
}
