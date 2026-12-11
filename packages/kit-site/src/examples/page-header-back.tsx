import { ArrowLeftIcon } from "lucide-react"

import {
  Button,
  PageHeader,
  PageHeaderActions,
  PageHeaderContent,
  PageHeaderDescription,
  PageHeaderTitle,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

export default function PageHeaderBack() {
  return (
    <div className="flex w-full max-w-3xl flex-col gap-4">
      <Button variant="ghost" size="sm" className="-ms-2 self-start">
        <ArrowLeftIcon className="pk-rtl-flip" />
        Machines
      </Button>
      <PageHeader>
        <PageHeaderContent>
          <PageHeaderTitle>{machines.buildBox.name}</PageHeaderTitle>
          <PageHeaderDescription>{`Connected over SSH · ${machines.buildBox.sessions} sessions running`}</PageHeaderDescription>
        </PageHeaderContent>
        <PageHeaderActions>
          <Button variant="outline">Disconnect</Button>
        </PageHeaderActions>
      </PageHeader>
      <Tabs defaultValue="overview">
        <TabsList variant="line">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="sessions">Sessions</TabsTrigger>
          <TabsTrigger value="logs">Logs</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
