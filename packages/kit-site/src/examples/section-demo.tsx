import {
  Item,
  ItemContent,
  ItemDescription,
  ItemGroup,
  ItemSeparator,
  ItemTitle,
  Section,
  SectionContent,
  SectionHeader,
  SectionTitle,
} from "@prismshadow/penguin-kit"

import { machines as demoMachines } from "../blocks/demo-data"

const machines = [
  { name: "This machine", detail: `Online · ${demoMachines.local.sessions} sessions` },
  { name: demoMachines.buildBox.name, detail: `Online · ${demoMachines.buildBox.sessions} sessions` },
  { name: demoMachines.gpuRunner.name, detail: "Offline · last seen 2 days ago" },
]

export default function SectionDemo() {
  return (
    <Section className="w-full max-w-lg">
      <SectionHeader>
        <SectionTitle>Machines</SectionTitle>
      </SectionHeader>
      <SectionContent>
        <ItemGroup>
          {machines.map((machine, index) => (
            <div key={machine.name}>
              {index > 0 && <ItemSeparator />}
              <Item size="sm" className="px-0">
                <ItemContent>
                  <ItemTitle>{machine.name}</ItemTitle>
                  <ItemDescription>{machine.detail}</ItemDescription>
                </ItemContent>
              </Item>
            </div>
          ))}
        </ItemGroup>
      </SectionContent>
    </Section>
  )
}
