import {
  AgentAvatar,
  Button,
  SettingsHero,
  SettingsHeroActions,
  SettingsHeroDescription,
  SettingsHeroMedia,
  SettingsHeroTitle,
} from "@prismshadow/penguin-kit"

export function SettingsHeroActionsDemo() {
  return (
    <SettingsHero className="w-full max-w-lg">
      <SettingsHeroMedia>
        <AgentAvatar id="release-notes" size="lg" />
      </SettingsHeroMedia>
      <SettingsHeroTitle>Release notes</SettingsHeroTitle>
      <SettingsHeroDescription>Drafts release notes from the changelog</SettingsHeroDescription>
      <SettingsHeroActions>
        <Button size="sm">New chat</Button>
        <Button size="sm" variant="outline">
          Edit profile
        </Button>
      </SettingsHeroActions>
    </SettingsHero>
  )
}
