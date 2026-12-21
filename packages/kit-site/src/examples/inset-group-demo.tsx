import {
  InsetGroup,
  InsetGroupContent,
  InsetGroupFootnote,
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

const languages = [
  { label: "System language", value: "system" },
  { label: "English", value: "en" },
  { label: "简体中文", value: "zh" },
]

export function InsetGroupDemo() {
  return (
    <InsetGroup className="w-full max-w-lg">
      <InsetGroupContent>
        <Item>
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
          <ItemContent>
            <ItemTitle id="general-model">Show the model on replies</ItemTitle>
          </ItemContent>
          <ItemActions>
            <Switch defaultChecked aria-labelledby="general-model" />
          </ItemActions>
        </Item>
      </InsetGroupContent>
      <InsetGroupFootnote>The language applies to this device only.</InsetGroupFootnote>
    </InsetGroup>
  )
}
