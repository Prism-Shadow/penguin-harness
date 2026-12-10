import { Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

export function TabsDisabled() {
  return (
    <Tabs defaultValue="sessions">
      <TabsList>
        <TabsTrigger value="sessions">Sessions</TabsTrigger>
        <TabsTrigger value="usage" disabled>
          Usage
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
