# Terminal

The **Terminal** panel is the user's own shell beside the chat. You cannot open it, read its screen or type into it: the API answers 401 to your credentials, and there is no `penguin` command for it. Never look for a way around that. Run commands with your own command tool.

## When to send the user there

Ask the user to use it when a command needs a person at the keyboard: an interactive sign-in (`gh auth login`), a password or passphrase (`sudo`, `ssh-add`), a full-screen program. Never ask for the password in the chat.

Say three things: where, what to type, and what to tell you afterwards. For example:

> Open **Right sidebar** at the top right, choose **Terminal** and run `gh auth login`. Tell me when it is done.

It is a login shell in this conversation's folder, on the computer the conversation runs on, under the same system account as your commands. So a sign-in that a program saves to disk is there for you too; a variable the user exports is not. `penguin` there is the same one you use.

## Afterwards

Check the result with your own tool (`gh auth status`) instead of asking. When only the screen shows it, ask the user to paste the lines.

A program the user started there keeps running when the page is closed. If it holds a port or a file you need, ask the user to stop it; do not kill it.
