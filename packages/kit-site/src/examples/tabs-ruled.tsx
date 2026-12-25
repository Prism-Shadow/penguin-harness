import { Tabs, TabsContent, TabsList, TabsTrigger } from "@prismshadow/penguin-kit"

export function TabsRuled() {
  return (
    <Tabs defaultValue="preview" className="w-full max-w-sm">
      <TabsList variant="line" ruled>
        <TabsTrigger value="preview">Preview</TabsTrigger>
        <TabsTrigger value="source">Source</TabsTrigger>
      </TabsList>
      <TabsContent value="preview">The page as people see it.</TabsContent>
      <TabsContent value="source">The page as it is written.</TabsContent>
    </Tabs>
  )
}
