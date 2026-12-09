import { PlusIcon, SearchIcon } from "lucide-react"

import {
  Button,
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
} from "@prismshadow/penguin-kit"

export default function PageHeaderDemo() {
  return (
    <PageHeader className="w-full max-w-3xl">
      <PageHeaderContent>
        <PageHeaderTitle>Agents</PageHeaderTitle>
        <PageHeaderDescription>2 running</PageHeaderDescription>
      </PageHeaderContent>
      <PageHeaderActions>
        <InputGroup className="w-56 max-sm:flex-1">
          <InputGroupAddon>
            <SearchIcon />
          </InputGroupAddon>
          <InputGroupInput placeholder="Search agents" aria-label="Search agents" />
        </InputGroup>
        <Button>
          <PlusIcon />
          New agent
        </Button>
      </PageHeaderActions>
    </PageHeader>
  )
}
