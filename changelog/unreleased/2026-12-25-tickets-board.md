# The tickets board says first what is stuck and what waits for you

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `kit`, `server`

[中文版](2026-12-25-tickets-board.zh.md)

Company mode's **Tickets** page is drawn anew:

- A blocked card begins with its reason. "3 days late" and "Waiting for you" stand on the card in words, and such cards come first in their column.
- A row above the board counts and picks out the blocked and overdue tickets and those that wait for you.
- A move takes effect at once and can be undone. Only rejecting asks for a reason. A card also moves from its right-click menu.
- Each column scrolls under its own title. **Done** and **Rejected** start with the five tickets closed last.
- An open ticket shows its column under the title, where you can change it, and leaves out what is empty.

The component kit gains `Board`, columns of cards for the stages of a piece of work. The tickets API tells when a done or rejected ticket was closed (`closedAt`).
