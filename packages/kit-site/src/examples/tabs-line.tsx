import { Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

export function TabsLine() {
  return (
    <Tabs defaultValue="sessions">
      <TabsList variant="line">
        <TabsTrigger value="sessions">Sessions</TabsTrigger>
        <TabsTrigger value="usage">Usage</TabsTrigger>
        <TabsTrigger value="machines">Machines</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
