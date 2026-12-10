import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@prismshadow/penguin-kit"
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@prismshadow/penguin-kit"

import { machines, monthCost, projects, runningSessions, sessionLimits, usd, waitingSessions } from "../blocks/demo-data"

const online = Object.values(machines).filter((m) => m.online).length

export function TabsDemo() {
  return (
    <Tabs defaultValue="sessions" className="w-[400px]">
      <TabsList>
        <TabsTrigger value="sessions">Sessions</TabsTrigger>
        <TabsTrigger value="usage">Usage</TabsTrigger>
        <TabsTrigger value="machines">Machines</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>
      <TabsContent value="sessions">
        <Card>
          <CardHeader>
            <CardTitle>Sessions</CardTitle>
            <CardDescription>Today</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {`${runningSessions.length} running, ${waitingSessions.length} waiting for approval.`}
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="usage">
        <Card>
          <CardHeader>
            <CardTitle>Usage</CardTitle>
            <CardDescription>This month</CardDescription>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {`${usd(monthCost)} across ${projects.length} projects.`}
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="machines">
        <Card>
          <CardHeader>
            <CardTitle>Machines</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {`${online} of ${Object.keys(machines).length} online. gpu-runner was last seen 2 days ago.`}
          </CardContent>
        </Card>
      </TabsContent>
      <TabsContent value="settings">
        <Card>
          <CardHeader>
            <CardTitle>Settings</CardTitle>
          </CardHeader>
          <CardContent className="text-sm text-muted-foreground">
            {`New sessions stop at $${sessionLimits.budget}, ${sessionLimits.turns} turns or ${sessionLimits.timeoutMin} minutes.`}
          </CardContent>
        </Card>
      </TabsContent>
    </Tabs>
  )
}
