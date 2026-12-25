# Degraded service

Keep what still works usable, and mark only the part that failed.

## Guidelines

- Keep the parts that still work on screen and usable.
- Put a banner over the area a lasting outage affects, and name the cause.
- Mark a part that failed to load in its own place, with Retry.
- Keep what the person typed, and send it when service is back.

## Do and don’t

**Do**

One machine failed; the other two still show.
**Don’t**

One failed part takes the whole page down.
**Do**

Once back online, the queued message goes on its own.
**Don’t**

The message failed, and nothing will send it again.
**Do**

The banner names the provider and what stopped.
**Don’t**

“Network error” doesn’t say why two chats paused.

## Related

- [Alert](../alert.md)
- [Toast](../toast.md)
- [Status](../status.md)
- [Notifications](../flows/notification-hierarchy.md)
- [Loading](../flows/loading.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

When part of the product stops working, the rest keeps working. Say what failed, where it failed, and what still works; keep what the person typed; and offer to try again. A lasting outage (offline, a provider down) gets a banner over the area it affects. A part that failed to load says so in its own place, with Retry. Nothing that still works is hidden behind an error.

**Use when**

- The connection is lost, a provider or a machine doesn’t respond, or one part of a page fails to load while the rest does.

**Don’t use when**

- One action failed and nothing is degraded afterwards: report it where the action was ([Notifications](../flows/notification-hierarchy.md), rule 5 or 6).
- A form field is wrong: see [Forms](../flows/forms.md).

### Components used

- [Alert](../alert.md) as `AlertBanner`: a lasting outage, across the top of the area it affects.
- [Alert](../alert.md) with `variant="destructive"`: a part that failed to load, in its place, with an `AlertAction` for Retry.
- [Status](../status.md): what each affected item is doing now (Paused, Offline); a queued message gets a muted line, not a status.
- [Spinner](../spinner.md): inside Retry while it retries.
- [Toast](../toast.md): only when service comes back and something queued was sent.

### States

| What failed | Where it shows | What still works | Clears when |
|---|---|---|---|
| The connection (offline) | A warning banner at the top of the app | Reading everything already loaded; writing messages, which wait | The connection is back; queued messages are sent |
| A provider | A warning banner over the chats that use it; their status is Paused | Every chat on another provider | The provider answers again |
| A machine | Its row or card shows the error with Retry; its chats show Offline | Every other machine | It reconnects |
| One part of a page | An inline destructive alert in that part, with Retry | The rest of the page | Retry succeeds |
| Everything (the server is down) | A full-page error with Retry and the time of the next try | Nothing | The server answers |

### Behaviour rules

1. Find the smallest area the failure affects and show it there. The first match wins: one part of a page, then one machine or provider, then the connection, then the whole server.
2. Never replace a page with an error when only a part of it failed. The parts that loaded stay on screen and usable.
3. A lasting failure (offline, a provider down, a quota reached) gets an `AlertBanner variant="warning"` at the top of the area it affects, under the header. It names the cause and says what still works or what waits. It stays until the failure clears, and it has no close button.
4. A part that failed to load shows an `Alert variant="destructive"` in its own place, sized to that part, with Retry as its `AlertAction`.
5. Name the cause when it is known: the provider, the machine, the connection. “Network error” alone is not a cause.
6. Keep what the person typed. A message written while offline waits in the conversation with a muted line that says when it will go (“Sends when you reconnect”); a form keeps its values.
7. Retry by itself with a growing interval (5 s, 10 s, 30 s, then every minute) for a connection or a provider, and say when the next try is if it is over 10 seconds away. A manual Retry is always there too.
8. While retrying, show the spinner in the Retry button, not over the area.
9. When the failure clears, remove the banner and the inline errors without a message. If something queued was sent, say so once with a toast (“2 messages sent”).
10. Mark affected items with their own status (`Status` Paused, Offline) and a queued message with a muted line (“Sends when you reconnect”), so a list read without the banner still says what is wrong.
11. Use warning for a degraded state that will likely recover, destructive for a part that failed outright. Never both on one area.

### Copy

| Moment | en | zh |
|---|---|---|
| Offline banner | You’re offline. Messages you send now are queued and sent when you reconnect. · Retry now | 你已离线。现在发送的消息会先排队，重新连接后再发出。 · 立即重试 |
| Queued message | Sends when you reconnect | 重新连接后发送 |
| Provider down | Anthropic isn’t serving Claude Opus 5.5. Chats that use it are paused. | Anthropic 暂时无法提供 Claude Opus 5.5，使用它的对话已暂停。 |
| Paused chat | Paused | 已暂停 |
| Part failed | Couldn’t load the chats on build-box-02. · Retry | 无法加载 build-box-02 上的对话。 · 重试 |
| Next try | Trying again in 30 s · Retry now | 30 秒后重试 · 立即重试 |
| Back | 2 messages sent | 已发送 2 条消息 |
