# Files panel

Use this when the user should see, open or edit a file you made. The panel shows this conversation's Workspace beside the chat. You work on files with your own file and shell tools; there is no `penguin` command for the panel and no need for one.

## Hand a file to the user

Write it inside the Workspace, then name it in your reply by its path from the Workspace root. A click opens it in the panel.

- Inline code: `reports/q3.md`. This works for a path without spaces and with a common extension.
- A Markdown link for everything else, spaces encoded: `[Q3 figures](reports/Q3%20figures.parquet)`.

Check that the file exists before you name it (`ls -l <path>`): a link to a missing file still opens the panel, which then says it is missing.

These do not open: a path outside the Workspace, one that starts with `~`, a `file:` address. Copy the file into the Workspace first. A Markdown image of a local file does not show in a reply: name the file instead.

## What the panel can show

- Markdown, HTML, code and text, images, PDF, video and audio open in place. Office files and archives are only offered as a download, so give a PDF or Markdown copy when the user wants to read it at once.
- Text is shown and editable up to 1 MB. For longer output, write a summary file beside it.
- A web page of several files, or one that needs storage or sign-in, may not work in the preview. Its header has **Open in new tab**.

## While the user edits

The user can change files there at any time. Read a file again before you rewrite one that you have not touched in this turn, and keep their changes.

## What only the user can do

Opening the panel yourself, uploading from their computer and showing a file in their system's file manager are not possible for you. Tell them:

- Open it: **Right sidebar** at the top right of the chat, then **Files**.
- Browse a folder without a conversation: **…** on its group in the sidebar, then **Browse files**.
- Point you at something: right-click a file, or text selected in it, then **Add to conversation**.
- Upload: drop files on the panel, up to 14 MB each. For a larger file, ask for its path on this computer.
