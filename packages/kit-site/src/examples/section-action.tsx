import { PlusIcon } from "lucide-react"

import {
  Button,
  Section,
  SectionAction,
  SectionContent,
  SectionDescription,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit"

export default function SectionActionDemo() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-8">
      <Section>
        <SectionHeader>
          <SectionTitle>
            Environment variables
            <span className="text-muted-foreground text-sm font-normal">3</span>
          </SectionTitle>
          <SectionDescription>Passed to every command the agent runs.</SectionDescription>
          <SectionAction>
            <Button variant="outline" size="sm">
              <PlusIcon />
              Add
            </Button>
          </SectionAction>
        </SectionHeader>
        <SectionContent className="text-muted-foreground font-mono text-xs">
          NODE_ENV, CI, PNPM_HOME
        </SectionContent>
      </Section>
      <Section>
        <SectionHeader>
          <SectionTitle>Scheduled sessions</SectionTitle>
          <SectionAction>
            <Button variant="link" size="sm" className="px-0">
              View all
            </Button>
          </SectionAction>
        </SectionHeader>
        <SectionContent className="flex flex-col gap-1 text-sm">
          <span>Release checklist for 0.3</span>
          <span>Nightly dependency audit</span>
        </SectionContent>
      </Section>
    </div>
  )
}
