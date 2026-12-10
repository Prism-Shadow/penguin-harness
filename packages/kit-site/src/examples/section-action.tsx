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

import { projectEnv } from "../blocks/demo-data"

export default function SectionActionDemo() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-8">
      <Section>
        <SectionHeader>
          <SectionTitle>
            Environment variables
            <span className="text-muted-foreground text-sm font-normal">{projectEnv.length}</span>
          </SectionTitle>
          <SectionDescription>Passed to every command the agent runs.</SectionDescription>
          <SectionAction>
            <Button variant="outline" size="sm">
              <PlusIcon />
              Add
            </Button>
          </SectionAction>
        </SectionHeader>
        <SectionContent className="text-muted-foreground flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {projectEnv.map((name) => (
            <code key={name} className="font-mono">
              {name}
            </code>
          ))}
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
