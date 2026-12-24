import * as React from "react"
import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  ListDetail,
  ListDetailBack,
  ListDetailContent,
  ListDetailList,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowButton,
} from "@prismshadow/penguin-kit"

import { models } from "../blocks/demo-data"

const providers = [...new Set(Object.values(models).map((model) => model.provider))]

export default function ListDetailDemo() {
  const [chosen, setChosen] = React.useState<string>(providers[0])
  const [open, setOpen] = React.useState(false)
  return (
    <ListDetail open={open} onOpenChange={setOpen}>
      <ListDetailList aria-label="Providers">
        <SidebarMenu>
          {providers.map((provider) => (
            <SidebarMenuItem key={provider}>
              <SidebarMenuButton
                isActive={provider === chosen}
                aria-current={provider === chosen || undefined}
                onClick={() => {
                  setChosen(provider)
                  setOpen(true)
                }}
              >
                <span>{provider}</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          ))}
        </SidebarMenu>
      </ListDetailList>
      <ListDetailContent>
        <ListDetailBack>Providers</ListDetailBack>
        <InsetGroup>
          <InsetGroupLabel>{chosen}</InsetGroupLabel>
          <InsetGroupContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead>ID</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {Object.values(models)
                  .filter((model) => model.provider === chosen)
                  .map((model) => (
                    <TableRow key={model.id}>
                      <TableCell>
                        <TableRowButton>{model.name}</TableRowButton>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">{model.id}</TableCell>
                    </TableRow>
                  ))}
              </TableBody>
            </Table>
          </InsetGroupContent>
        </InsetGroup>
      </ListDetailContent>
    </ListDetail>
  )
}
