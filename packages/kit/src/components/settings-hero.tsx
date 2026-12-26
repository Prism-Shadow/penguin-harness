import { part } from "../lib/part"

/** The top of a settings page: its large icon beside the title, an optional line under the title. */
const SettingsHero = part("div", "pk-settings-hero")
const SettingsHeroMedia = part("div", "pk-settings-hero-media")
const SettingsHeroTitle = part("h1", "pk-settings-hero-title", "pk-font-heading pk-page-header-title min-h-0")
const SettingsHeroDescription = part("p", "pk-settings-hero-description", "pk-page-header-description")

/** What can be done with the page's subject, under its line (a page about one thing: an agent, a project). */
const SettingsHeroActions = part("div", "pk-settings-hero-actions")

export { SettingsHero, SettingsHeroMedia, SettingsHeroTitle, SettingsHeroDescription, SettingsHeroActions }
