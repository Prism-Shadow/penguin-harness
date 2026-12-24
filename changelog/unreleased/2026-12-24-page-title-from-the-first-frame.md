# A page has its title and controls from the first frame

- **Date:** 2026-12-24
- **Type:** fix
- **Scope:** `organization`, `session`, `agent`, `kit`, `web`

[中文版](2026-12-24-page-title-from-the-first-frame.zh.md)

A company's overview, the tool pages (Terminals, Browsers) and an Agent's settings drew one page while loading and another once loaded, so an open menu closed and the keyboard lost its place. Each is one page now. The overview shows the organization's name, state, mission and the button to the CEO's desk as soon as the list of organizations is read, and keeps their places until then. The settings do the same with the Agent's name and tabs; when an Agent can't be opened its name and the way back stay, and with no Project the page says so. A tool page says that it is loading where it said for a moment that the tool can't open. The kit's PageHeaderDescription takes `render`, so a Skeleton can hold its place. A test opens every page with slow answers and refuses a title or a scroll area that is made twice.
