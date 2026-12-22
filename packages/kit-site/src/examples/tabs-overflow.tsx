import { Tabs, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

export function TabsOverflow() {
  return (
    <Tabs defaultValue="sessions" className="w-64">
      <TabsList variant="line" overflow="menu" className="w-full justify-start">
        <TabsTrigger value="sessions">Chats</TabsTrigger>
        <TabsTrigger value="usage">Usage</TabsTrigger>
        <TabsTrigger value="machines">Machines</TabsTrigger>
        <TabsTrigger value="models">Models</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
