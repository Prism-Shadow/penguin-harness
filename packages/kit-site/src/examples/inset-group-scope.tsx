import { KeyboardIcon, ServerIcon } from "lucide-react"

import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupDescription,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
} from "@prismshadow/penguin-kit"

import { machines } from "../blocks/demo-data"

const targets = [
  { label: "This machine", value: "local" },
  { label: machines.buildBox.name, value: "build-box-02" },
  { label: machines.gpuRunner.name, value: "gpu-runner" },
]

export function InsetGroupScope() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-6">
      <InsetGroup>
        <InsetGroupLabel>Composer</InsetGroupLabel>
        <InsetGroupDescription>Only you</InsetGroupDescription>
        <InsetGroupContent>
          <Item>
            <ItemMedia variant="icon">
              <KeyboardIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle id="scope-send">Send with ⌘ Enter</ItemTitle>
            </ItemContent>
            <ItemActions>
              <Switch aria-labelledby="scope-send" />
            </ItemActions>
          </Item>
        </InsetGroupContent>
      </InsetGroup>
      <InsetGroup>
        <InsetGroupLabel>Machines</InsetGroupLabel>
        <InsetGroupDescription>Everyone in the workspace</InsetGroupDescription>
        <InsetGroupContent>
          <Item>
            <ItemMedia variant="icon">
              <ServerIcon />
            </ItemMedia>
            <ItemContent>
              <ItemTitle id="scope-machine">Default machine</ItemTitle>
              <ItemDescription>New chats start here unless the person picks another machine.</ItemDescription>
            </ItemContent>
            <ItemActions>
              <Select items={targets} defaultValue="build-box-02">
                <SelectTrigger variant="plain" aria-labelledby="scope-machine">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {targets.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ItemActions>
          </Item>
        </InsetGroupContent>
      </InsetGroup>
    </div>
  )
}
