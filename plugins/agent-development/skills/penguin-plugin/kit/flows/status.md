# Status

Show a state with an icon and a word, and keep color for what needs the person.

1. The group rolls up
2. Running work stays quiet
3. Icon and word
4. A shape for each state

## Guidelines

- Pair every status color with an icon and a word.
- Keep running work quiet; color goes to what needs the person.
- Use one word for a state everywhere: the row, the group, the filter.
- Roll a group up to its most urgent state.

## Do and don’t

**Do**

Each state has a shape and a word.
**Don’t**

Three dots that only color tells apart.
**Do**

Color goes only on the icons.
**Don’t**

Every row shouts, so the failure doesn’t stand out.
**Do**

The project shows that one chat waits for approval.
**Don’t**

The collapsed project says Running and hides the approval.

## Related

- [Status](../status.md)
- [Badge](../badge.md)
- [Spinner](../spinner.md)
- [Notifications](../flows/notification-hierarchy.md)
- [Tool approval](../flows/tool-approval.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

A status is a shape and a word, with color on the shape. Each state has its own icon, so the states part without color; each has one word, used everywhere it appears. Work that is running stays quiet; color goes to what needs the person: a waiting approval, a failure. A group shows the most urgent state of what it holds, so nothing that needs the person hides inside a collapsed row.

**Use when**

- A session, a run, a machine, a task or any item has a state the person scans for.

**Don’t use when**

- A message about something that happened: see [Notifications](../flows/notification-hierarchy.md).
- A count of unread items with no state: use a Badge with the number.

### Components used

- [Status](../status.md): `status` (`running`, `pending`, `success`, `warning`, `error`, `stopped`, `idle`) with the kit’s word or your own; `variant="dot"` beside a word that already says the state.
- [Badge](../badge.md): an unread count on a tab, with no state.
- [Spinner](../spinner.md): inside Status for running; nowhere else for a state.

### States

| State | `status` | Icon | Color | Word (en / zh) |
|---|---|---|---|---|
| Running | `running` | Spinner | Quiet (muted; the dot variant is glacier, so it never reads as stopped) | Running / 运行中 |
| Waiting for the person | `pending` | Hourglass | Warning | Waiting for approval / 等待审批 |
| Needs attention | `warning` | Triangle | Warning | Needs attention / 需要处理 |
| Failed | `error` | Octagon | Destructive | Failed / 失败 |
| Done | `success` | Check | Success | Done / 已完成 |
| Stopped, paused or offline (Online is the absence of a state: show nothing) | `stopped` | Square | Muted | Stopped / 已停止; Paused / 已暂停; Offline / 离线 |
| Not started | `idle` | Dashed circle | Muted | Not started / 未开始 |

### Behaviour rules

1. Show a state with `Status`: its icon and its word. Never with color alone (a colored dot, colored text, a colored row).
2. Put the color on the icon only; the word stays in the line’s muted ink (DESIGN.md §Color).
3. Keep running work quiet: `running` takes no status hue. Color goes to states that need the person (`pending`, `warning`, `error`), and to `success` only where finishing is news.
4. Use one word for a state everywhere it appears: the row, the group, the filter, the notification. Take it from the table above. For `pending` pass the word as children: the kit’s default is the shorter “Waiting”.
5. A group (a project, a machine, a collapsed list) shows the most urgent state among its items, in this order: `pending`, `error`, `warning`, `running`, `stopped`, `success`, `idle`. Add how many items are in that state (“1 waiting for approval”).
6. Animate only a state that is still changing: the spinner of `running`. Nothing else pulses or blinks.
7. Use the dot variant only beside text that already names the state, or in a space too small for the icon; give a dot that stands alone an `aria-label`.
8. Don’t turn a status into a filled badge in a list or on a group; a badge is only for an unread count on a tab.
9. When a state changes while the person is looking, change it in place without animation, and announce it only if it needs the person (`pending`, `error`) through a `role="status"` region.

### Copy

| State | en | zh |
|---|---|---|
| Running | Running | 运行中 |
| Waiting | Waiting for approval | 等待审批 |
| Group roll-up | 1 waiting for approval | 1 项待审批 |
| Failed | Failed | 失败 |
| Done | Done | 已完成 |
| Paused | Paused | 已暂停 |
| Machine | Offline · Update needed (`warning`) | 离线 · 需要更新（`warning`） |
