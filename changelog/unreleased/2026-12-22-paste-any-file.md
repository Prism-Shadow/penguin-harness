# Pasting attaches any file, not only pictures

- **Date:** 2026-12-22
- **Type:** fix
- **Scope:** `web`
- **PR:** [#2337](https://github.com/Prism-Shadow/penguin-harness/pull/2337)

[中文版](2026-12-22-paste-any-file.zh.md)

Copying a CSV, a PDF or a Word file in Finder and pasting it into the message box did nothing, and with a picture among the copied files only the picture arrived. Pasted files are now attached the way dropped ones are, all of them.

## Details

- What else the clipboard holds is not attached: Finder puts the file's icon beside it, a browser puts the address beside a copied picture.
- Cells copied in Excel or Numbers and text copied in Word arrive as text; the picture those apps add stays out. A copied picture, chart or screenshot is still attached as a picture.
- A copied folder is refused by name, and so is a file the browser can't read.
- A message to a subagent, a message in a company channel and the API tab's trial carry text only: a file pasted or dropped there is refused with the reason. Cells copied in Excel, which a channel swallowed, arrive as text.
