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

const machines = [
  { name: "gpu-runner-eu-1", detail: "Connected · 2 sessions" },
  { name: "mira-macbook", detail: "Connected · idle" },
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
