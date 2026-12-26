# Colors that tell things apart, and blue switches

- **Date:** 2026-12-26
- **Type:** feature
- **Scope:** `kit`, `web`, `kit-site`, `agent-development`, `ui-rules`

[中文版](2026-12-26-color-for-kinds.zh.md)

Things of different kinds now have different colors in the Web App. On the Agent page each remote machine has a color of its own, the same in the App Center and in Machines. The rows of an Agent's page, the kinds of models in the model library and the skills of an Agent have colored icons, and a model in use is marked in blue. In the App Center an update stands on a blue label and what waits for you on a yellow one. In the cost center a model or an Agent has the same color each time, an Agent that of its penguin; only where two would share one, the second takes another.

Switches, checkboxes, radio buttons, sliders and progress bars are blue when they are on. If you picked an accent color in Settings, or a theme with a color of its own, they take that. The main button stays black.

## Details

- `Badge`, `AvatarFallback`, `IconTile`, `ItemMedia`, `EntityCardMedia`, `EmptyMedia` and `Progress` take `color`: `blue`, `orange`, `teal`, `violet`, `olive`, `pink` or `green`. Charts and `UsageBar` take the same names.
- `kindColorOf(id)` gives a thing its color, `kindColorsOf(ids)` up to four things a color each, and `agentColorOf(id)` an Agent that of its penguin.
- `--control-on` is the color of a control that is on.
- The guide for Agents that write apps says when a page uses color, and the check of UI rules accepts these names.
