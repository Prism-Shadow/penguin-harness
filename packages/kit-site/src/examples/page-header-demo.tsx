import { DownloadIcon, EllipsisIcon, PlusIcon, RefreshCwIcon, SearchIcon } from "lucide-react"

import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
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
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="icon" aria-label="More actions" />}>
                <EllipsisIcon />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem>
                  <RefreshCwIcon />
                  Refresh
                </DropdownMenuItem>
                <DropdownMenuItem>
                  <DownloadIcon />
                  Export
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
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
