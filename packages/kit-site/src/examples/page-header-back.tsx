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
      {/* One left edge: the back arrow, the title and the first tab label (with its underline) start
          at the same x. The button and the line list are pulled out by their own inset. */}
      <Button variant="ghost" size="sm" className="-ms-2.5 self-start">
        <ArrowLeftIcon data-icon="inline-start" className="pk-rtl-flip" />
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
        <TabsList variant="line" className="-ms-[3px] gap-4">
          <TabsTrigger value="overview" className="border-x-0 px-0">Overview</TabsTrigger>
          <TabsTrigger value="sessions" className="border-x-0 px-0">Sessions</TabsTrigger>
          <TabsTrigger value="logs" className="border-x-0 px-0">Logs</TabsTrigger>
        </TabsList>
      </Tabs>
    </div>
  )
}
