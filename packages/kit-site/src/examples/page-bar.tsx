import { PlusIcon } from "lucide-react"

import {
  Button,
  Item,
  ItemContent,
  ItemGroup,
  ItemTitle,
  PageBar,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"

import { agentList } from "../blocks/demo-data"

export default function PageBarDemo() {
  return (
    <div className="h-80 w-full overflow-hidden rounded-xl border bg-background">
      <PageBar>
        <PageFrame>
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>Agents</PageHeaderTitle>
              <PageHeaderDescription>{`${agentList.length} agents`}</PageHeaderDescription>
            </PageHeaderContent>
            <PageHeaderActions>
              <Button size="sm">
                <PlusIcon />
                New agent
              </Button>
            </PageHeaderActions>
          </PageHeader>
          <ItemGroup>
            {agentList.map((agent) => (
              <Item key={agent.name} variant="outline">
                <ItemContent>
                  <ItemTitle>{agent.name}</ItemTitle>
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </PageFrame>
      </PageBar>
    </div>
  )
}
