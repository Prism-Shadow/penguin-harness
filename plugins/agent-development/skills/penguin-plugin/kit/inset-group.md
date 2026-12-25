# Inset Group

A settings section, its heading over one rounded card of rows divided by inset hairlines.

Import from `@prismshadow/penguin-kit`: `InsetGroup`, `InsetGroupHeader`, `InsetGroupAction`, `InsetGroupLabel`, `InsetGroupDescription`, `InsetGroupContent`, `InsetGroupFootnote`, `InsetGroupFooter`.

## Props

- **InsetGroupFooter** `open?: boolean`

## Usage

```tsx
import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupLabel,
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemMedia,
  ItemTitle,
  Switch,
} from "@prismshadow/penguin-kit"
```

```tsx
<InsetGroup>
  <InsetGroupLabel>Chats</InsetGroupLabel>
  <InsetGroupContent>
    <Item>
      <ItemMedia variant="icon">
        <BotIcon />
      </ItemMedia>
      <ItemContent>
        <ItemTitle id="show-model">Show the model on replies</ItemTitle>
        <ItemDescription>Each reply names the model that wrote it.</ItemDescription>
      </ItemContent>
      <ItemActions>
        <Switch aria-labelledby="show-model" />
      </ItemActions>
    </Item>
  </InsetGroupContent>
</InsetGroup>
```

## Composition

```text
InsetGroup
├── InsetGroupHeader
│   ├── InsetGroupLabel
│   ├── InsetGroupDescription
│   └── InsetGroupAction
├── InsetGroupContent
│   ├── Item
│   ├── Item
│   └── InsetGroupFooter
└── InsetGroupFootnote
```

## A whole example

```tsx
import { BotIcon, LanguagesIcon } from "lucide-react"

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

const languages = [
  { label: "System language", value: "system" },
  { label: "English", value: "en" },
  { label: "简体中文", value: "zh" },
]

export function InsetGroupDemo() {
  return (
    <InsetGroup className="w-full max-w-lg">
      <InsetGroupLabel>General</InsetGroupLabel>
      <InsetGroupDescription>Applies on this device only.</InsetGroupDescription>
      <InsetGroupContent>
        <Item>
          <ItemMedia variant="icon">
            <LanguagesIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle id="general-language">Language</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Select items={languages} defaultValue="system">
              <SelectTrigger variant="plain" aria-labelledby="general-language">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {languages.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </ItemActions>
        </Item>
        <Item>
          <ItemMedia variant="icon">
            <BotIcon />
          </ItemMedia>
          <ItemContent>
            <ItemTitle id="general-model">Show the model on replies</ItemTitle>
            <ItemDescription>Each reply names the model that wrote it.</ItemDescription>
          </ItemContent>
          <ItemActions>
            <Switch defaultChecked aria-labelledby="general-model" />
          </ItemActions>
        </Item>
      </InsetGroupContent>
    </InsetGroup>
  )
}
```
