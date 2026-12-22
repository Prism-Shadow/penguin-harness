import { part } from "../lib/part"

/** The top of a settings page: its large icon beside the title, an optional line under the title. */
const SettingsHero = part("div", "pk-settings-hero")
const SettingsHeroMedia = part("div", "pk-settings-hero-media")
const SettingsHeroTitle = part("h1", "pk-settings-hero-title", "pk-font-heading pk-page-header-title min-h-0")
const SettingsHeroDescription = part("p", "pk-settings-hero-description", "pk-page-header-description")

export { SettingsHero, SettingsHeroMedia, SettingsHeroTitle, SettingsHeroDescription }
