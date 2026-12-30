# AI Slides opens with the decks as pictures, and no words get lost

- **Date:** 2026-12-25
- **Type:** feature
- **Scope:** `plugins/use-bento-slides`, `ui-gallery`

[中文版](2026-12-25-slides-page.zh.md)

AI Slides starts with one message box, the layouts to start from, and every deck shown by its first slide. In a deck the slides fill the page, and the AI chat and the format settings open beside them.

## Details

- The box for the AI comes first, then the layouts in one row, then your decks. **Rename** and **Delete** are in the menu of each deck.
- The editor has one toolbar, in the app's language, colors and text size. A deck keeps its own colors.
- **Slides** on the toolbar shows or hides the list of slides. In a small window the list starts hidden, so that the slide keeps its size.
- The words in an open text box are saved at every pause, and again when a lost connection is back. Before, they were saved only when you left the box, so a reload lost them.
- Two windows on one deck hear of each other's saves. When both change the same thing, yours stays and the other version is in the version history.
- A message you have not sent stays with its deck while the page is open. If a deck's file is removed while you have changes, the page asks first and can keep them as a new deck.
- A presentation can be dropped on the page to import it.
- **File** has **Export as images…**, for the slide you see or for all of them, a file each. Before, all of them gave no file.
- **Document properties…** in the same menu is a window of its own. **More** has the smaller pictures, the deck from JSON and the keyboard shortcuts.
- An answer you stop says **Stopped**. Before, it also showed “Task aborted”, in English in every language.
- An answer to a comment on a slide carries your name. Before, the editor took none.
- **Present** takes the whole screen, and its bar shows only at the top edge. Afterwards the keyboard is on the slides again.
- On a narrow page the chat stands in the slides' place instead of over them.
- One badly written deck no longer keeps the list from loading.
- An installed copy takes the new page with its next update in App Center.
