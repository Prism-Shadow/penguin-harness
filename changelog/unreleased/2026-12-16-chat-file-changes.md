# Web: see which files a turn edited, and open the files a reply names

- **Date:** 2026-12-16
- **Type:** feature
- **Scope:** `library/workspace`, `library/session`, `library/organization`, `server`, `web`, `ui`
- **PR:** [#2275](https://github.com/Prism-Shadow/penguin-harness/pull/2275)
- **Issue:** [#1499](https://github.com/Prism-Shadow/penguin-harness/issues/1499)

[中文版](2026-12-16-chat-file-changes.zh.md)

When a turn edits files, a card under its reply now says how many, with the added and removed lines of each. Selecting a file opens its line-by-line diff in the new **Changes** panel of the sidebar.

## The card and the panel

- The panel shows the latest turn, another turn, or the whole Session. Each file unfolds into its diff in place, as one column or side by side.
- A turn that was stopped halfway has its card too, for the files it had already edited.
- A line edited several times shows as its final change, and an edit that was undone is not listed. Edits by subagents count.
- The changes are read from the records of `edit_file` and `write_file` in the Trace, so earlier Sessions have them too and the Workspace does not have to be a git repository. Files that a command changed are not listed.
- In a git repository the panel also offers **Uncommitted changes**: what `git diff HEAD` shows, plus new files, so files that a command changed are there too.

## Diffs in the steps

- An `edit_file` or `write_file` step opens to its diff instead of the raw arguments and output.
- An `edit_file` call waiting for approval shows what it would replace as a diff.

## File names in a reply

- Inline code that names a file of the Workspace opens it in the Files panel, also with a shortened path. Links to files open the same way.
- Each name is drawn as a link with the icon of its file type in front, so it no longer looks like inline code. Its whole path shows on hover.
- A name or link with a line (`src/app.ts:42`, `src/app.ts:42-50`, `src/app.ts#L42`) opens the file's source there, with the lines marked.
- Files in the Files panel's tree and the folder picker have the icon of their type too, instead of the same grey page for all. The card and attached files show the same icons.
- File paths in company mode look and open the same way. A link in an employee's conversation to a file outside its own Workspace opens in the preview; before, it did nothing.
- The card that listed the files a reply mentioned is gone; the names themselves open now.

## Details

- New routes: `GET /api/sessions/:sessionId/task-changes` lists the files of each Task with their line counts, and `GET /api/sessions/:sessionId/changes` returns the diffs, of one Task with `?task=<id>`. `GET /api/sessions/:sessionId/uncommitted-changes` returns what git has not committed; reading it writes nothing in the repository and runs none of the hooks, filters or diff programs the repository configures.
- `GET /api/projects/:projectId/organizations` gives each organization's `appDataDir`, the absolute path `<app_data_dir>` stands for.
