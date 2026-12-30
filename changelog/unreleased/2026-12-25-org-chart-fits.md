# The org chart fits the page and says who is working

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `library/organization`, `packages/kit`

[中文版](2026-12-25-org-chart-fits.zh.md)

The org chart lay on a grey canvas that had to be dragged and zoomed, and in a narrow window people were cut off at its edges. It now fits any width: what doesn't fit side by side hangs under its manager as a list.

## Details

- **Hire an employee** is the page's main button. The form also asks whom the new person reports to.
- A person shows the ticket they have in progress, and who is working right now has the same turning ring as in the sidebar. A budget stop or a nearly spent budget is named; "On desk" and ¥0.00 no longer stand on every card.
- With large text the last line of a card ran over its bottom edge. The card now grows with the text.
- A click on a person opens their tickets, duties, spend and workspace, with the desk and every action.
- Name, picture, manager, budget and thinking level are one form now, **Edit**, in place of four entries in a menu of eight.
- The zoom is gone, as nothing is cut off any more.
- The kit has a new part for it, `OrgChart`. An `Item` that is a button now answers the pointer as one that is a link.
