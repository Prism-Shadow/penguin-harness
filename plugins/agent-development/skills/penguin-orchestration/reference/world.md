# Chat apps (Remote control)

A user can connect a conversation to their bot in Feishu, Telegram, QQ or WeChat. The app calls this **Remote control**. Messages to the bot then arrive as ordinary messages, and your replies go back to that chat. You are not told where a message came from.

Look it up when it matters:

```bash
curl -s --noproxy '*' -H "authorization: Bearer $PENGUIN_API_TOKEN" \
  "$PENGUIN_API_URL/api/sessions/$PENGUIN_SESSION_ID/messaging"
```

`bindings` is empty when nothing is connected. Otherwise read `binding.channel`, `binding.enabled`, `binding.lastChatKnown` (false until the bot has had a first message) and `status.state` with `status.lastError`.

## Reply so that it arrives

- **There is no send command.** Your reply is the message: write it as usual.
- **A file**: create or change it in the Workspace during this run and name its path in the reply. It follows the text. At most 5 files a run; pictures up to 10 MB, other files up to 30 MB.
- Keep it short and put the answer first; it is read on a phone. Tables and code blocks survive in some of the apps only.
- **Later or regularly**: a scheduled task bound to this conversation (`--session-id "$PENGUIN_SESSION_ID"`) replies into the chat too. Not in QQ, which allows only answers to a recent message; WeChat may hold a late reply until the user writes again.
- **An approval** cannot be given from the chat. The user gets a notice and decides in the app.

## What only the user should do

Connecting needs a token or a scan, and whoever can message the bot then controls this conversation. Never ask for a token or secret in the chat, and never switch a connection on or off yourself. Tell them:

1. Right-click this conversation in the sidebar, then **Remote control**.
2. Pick the app's tab. WeChat: **Connect by scanning**. QQ: **Connect by QR**. Telegram: paste the token from @BotFather, then **Save**. Feishu: paste the App ID and App Secret, then **Save**.
3. Turn on **Enable connection** and send the bot a message.

One bot serves one conversation at a time, and one conversation one app. PenguinHarness must be running for the bot to answer. When the user says the bot is silent, read `status` first, then point them to **Troubleshooting** in the same dialog.
