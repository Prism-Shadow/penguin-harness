import { BellIcon } from "lucide-react"

import {
  InsetGroup,
  InsetGroupContent,
  Item,
  ItemActions,
  ItemContent,
  ItemTitle,
  SettingsHero,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
  Switch,
} from "@prismshadow/penguin-kit"

export function SettingsHeroDemo() {
  return (
    <div className="flex w-full max-w-lg flex-col gap-4">
      <SettingsHero>
        <SettingsHeroMedia>
          <BellIcon className="size-10 text-muted-foreground" strokeWidth={1.5} />
        </SettingsHeroMedia>
        <SettingsHeroTitle>Notifications</SettingsHeroTitle>
        <SettingsHeroDescription>Muted until 9:00</SettingsHeroDescription>
      </SettingsHero>
      <InsetGroup>
        <InsetGroupContent>
          <Item>
            <ItemContent>
              <ItemTitle id="hero-approvals">Approval requests</ItemTitle>
            </ItemContent>
            <ItemActions>
              <Switch defaultChecked aria-labelledby="hero-approvals" />
            </ItemActions>
          </Item>
          <Item>
            <ItemContent>
              <ItemTitle id="hero-finished">Finished chats</ItemTitle>
            </ItemContent>
            <ItemActions>
              <Switch aria-labelledby="hero-finished" />
            </ItemActions>
          </Item>
        </InsetGroupContent>
      </InsetGroup>
    </div>
  )
}
