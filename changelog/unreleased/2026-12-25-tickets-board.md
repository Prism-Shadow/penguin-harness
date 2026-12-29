# The tickets board says first what is stuck and what waits for you

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `web`, `kit`, `server`

[中文版](2026-12-25-tickets-board.zh.md)

Company mode's **Tickets** page is drawn anew:

- A blocked card says its reason under the title. "3 days late", or "Waiting for you" where you have to decide, stands on the card in words. Such cards come first in their column.
- A row above the board counts and picks out the blocked tickets, the overdue ones and your own.
- A move takes effect at once. Undoing it also takes back what employees would have been told; if one has already read of it, or a session is working on the ticket, a line says so. Only rejecting asks for a reason, which stays in its box if the move fails. A card also moves from its right-click menu.
- Each column scrolls under its own title. **Done** and **Rejected** start with the five tickets closed last.
- An open ticket shows its column under the title, where you can change it, and leaves out what is empty. One **Edit** opens all its fields and texts.

The component kit gains `Board`, columns of cards for the stages of a piece of work. The tickets API tells when a done or rejected ticket was closed (`closedAt`), and `POST …/tickets/:ticketId/undo-move` takes a move back.
