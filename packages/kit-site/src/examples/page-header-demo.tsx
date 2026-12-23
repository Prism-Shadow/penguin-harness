import { ArchiveIcon, DownloadIcon, PlusIcon, RefreshCwIcon, SearchIcon } from "lucide-react"

import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  PageFrame,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderMore,
  PageHeaderSecondary,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"

import { agentList } from "../blocks/demo-data"

export default function PageHeaderDemo() {
  return (
    <PageFrame className="h-auto">
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>Agents</PageHeaderTitle>
          <PageHeaderDescription>{`${agentList.length} agents`}</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <InputGroup className="w-56">
            <InputGroupAddon>
              <SearchIcon />
            </InputGroupAddon>
            <InputGroupInput placeholder="Search agents" aria-label="Search agents" />
          </InputGroup>
          <PageHeaderSecondary>
            <Button variant="outline">
              <RefreshCwIcon />
              Refresh
            </Button>
            <Button variant="outline">
              <DownloadIcon />
              Export
            </Button>
          </PageHeaderSecondary>
          <PageHeaderMore>
            <Button variant="outline">
              <ArchiveIcon />
              Archived agents
            </Button>
          </PageHeaderMore>
          <Button>
            <PlusIcon />
            New agent
          </Button>
        </PageHeaderActions>
      </PageHeader>
    </PageFrame>
  )
}
