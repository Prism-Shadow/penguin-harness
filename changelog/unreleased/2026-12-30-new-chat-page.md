# New chat has the new message box, and other words can follow a message at once

- **Date:** 2026-12-30
- **Type:** feature
- **Scope:** `library/session`, `library/agent`, `web`

[中文版](2026-12-30-new-chat-page.zh.md)

New chat has the same message box as a conversation. The machine, the folder and the Agent are under it, beside the permission and the model.

## Details

- A message sent while the Agents, the models or the Project's defaults are still loading waits, and Send says so. Editing it, or going to choose another Agent or folder, takes it back. If something can't be read, a notice says what, and the text stays in the box.
- If you open New chat again while your first message is still on its way, you can write and send another one meanwhile.
- The conversation starts with the permission that the button showed, or a stricter one if the settings have changed since.
- An Agent is picked in a window that you can search and use with the keyboard. Employees of organizations are in a group of their own.
- When you move a conversation to another folder, files waiting in New chat are kept as a draft, also after a reload.
