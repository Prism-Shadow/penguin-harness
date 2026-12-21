import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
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
        <InsetGroupLabel>Only you</InsetGroupLabel>
        <InsetGroupContent>
          <Item>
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
        <InsetGroupLabel>Everyone in the workspace</InsetGroupLabel>
        <InsetGroupContent>
          <Item>
            <ItemContent>
              <ItemTitle id="scope-machine">Default machine</ItemTitle>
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
        <InsetGroupFootnote>New chats start here unless the person picks another machine.</InsetGroupFootnote>
      </InsetGroup>
    </div>
  )
}
