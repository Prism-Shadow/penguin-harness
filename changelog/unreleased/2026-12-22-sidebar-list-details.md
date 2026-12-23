# The sidebar's icons line up and grow with the text, and its hints stay out of the way

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`, `session`, `organization`, `kit`

[中文版](2026-12-22-sidebar-list-details.zh.md)

The sidebar's icons now follow the text size, stand on one vertical line at the row's end, and come from one icon set.

## Details

- At the largest text size the icons used to stay small beside the words.
- The mark of a chat that a script, a schedule or the API started was heavier and larger than the other marks.
- A row's **…** button no longer stays on after its menu is closed by a click elsewhere. It still shows for the keyboard's focus.
- A folder's full path now shows beside the sidebar. It used to cover the next rows and break in the middle of a word.
- Opening the sidebar on a phone no longer opens a hint over its first rows.
- On a touch screen, every row and button of the list is at least 40 px, and none lies over another. The **…** and **×** of an open app used to be so small and close that a tap on one could close the app.
- A folder whose chats are not loaded yet now stands where its last use puts it. It used to stand by when its newest chat was made, so a folder with a long-running chat stood too low.
- Going up the list with Shift+Tab no longer stops on chats hidden under the pinned headings.
- In a narrow sidebar at a large text size, your name keeps its room beside the buttons. The archived chats button gives way there; the same page is in Settings.
- With the app open in two windows, pinning a chat or a folder, folding one, or reading a chat in one window is no longer undone by the other.
