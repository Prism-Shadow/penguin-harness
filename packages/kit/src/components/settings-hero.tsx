import { part } from "../lib/part"

/** The centred card that opens a settings page: icon, title, one line; a control may follow. */
const SettingsHero = part("div", "settings-hero")
const SettingsHeroMedia = part("div", "settings-hero-media")
const SettingsHeroTitle = part("h1", "settings-hero-title", "pk-font-heading")
const SettingsHeroDescription = part("p", "settings-hero-description")

export { SettingsHero, SettingsHeroMedia, SettingsHeroTitle, SettingsHeroDescription }
