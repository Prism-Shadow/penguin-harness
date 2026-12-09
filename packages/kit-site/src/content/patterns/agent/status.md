## Summary

A status is a shape and a word, with color on the shape. Each state has its own icon, so the states part without color; each has one word, used everywhere it appears. Work that is running stays quiet; color goes to what needs the person: a waiting approval, a failure. A group shows the most urgent state of what it holds, so nothing that needs the person hides inside a collapsed row.

**Use when**

- A session, a run, a machine, a task or any item has a state the person scans for.

**Don’t use when**

- A message about something that happened: see [Notifications](/patterns/notification-hierarchy).
- A count of unread items with no state: use a Badge with the number.

## Components used

- [Status](/docs/components/status): `status` (`running`, `pending`, `success`, `warning`, `error`, `stopped`, `idle`) with the kit’s word or your own; `variant="dot"` beside a word that already says the state.
- [Badge](/docs/components/badge): an unread count on a tab, with no state.
- [Spinner](/docs/components/spinner): inside Status for running; nowhere else for a state.

## States

| State | `status` | Icon | Color | Word (en / zh) |
|---|---|---|---|---|
| Running | `running` | Spinner | Quiet (muted; the dot variant is glacier, so it never reads as stopped) | Running / 运行中 |
| Waiting for the person | `pending` | Hourglass | Warning | Waiting for approval / 待审批 |
| Needs attention | `warning` | Triangle | Warning | Needs attention / 需要处理 |
| Failed | `error` | Octagon | Destructive | Failed / 失败 |
| Completed | `success` | Check | Success | Completed / 已完成 |
| Stopped, paused or offline | `stopped` | Square | Muted | Stopped / 已停止; Paused / 已暂停; Offline / 离线 |
| Queued until a connection is back | `pending` | Hourglass | Warning | Sends when you reconnect / 重新连接后发送 |
| Not started | `idle` | Dashed circle | Muted | Not started / 未开始 |

## Behaviour rules

1. Show a state with `Status`: its icon and its word. Never with color alone (a colored dot, colored text, a colored row).
2. Put the color on the icon only; the word stays in the line’s muted ink (DESIGN.md §Color).
3. Keep running work quiet: `running` takes no status hue. Color goes to states that need the person (`pending`, `warning`, `error`), and to `success` only where finishing is news.
4. Use one word for a state everywhere it appears: the row, the group, the badge, the filter, the notification. Take it from the table above. For `pending` pass the word as children: the kit’s default is the shorter “Waiting”.
5. A group (a project, a machine, a collapsed list) shows the most urgent state among its items, in this order: `pending`, `error`, `warning`, `running`, `stopped`, `success`, `idle`. Add how many items are in that state (“1 waiting for approval”).
6. Animate only a state that is still changing: the spinner of `running`. Nothing else pulses or blinks.
7. Use the dot variant only beside text that already names the state, or in a space too small for the icon; give a dot that stands alone an `aria-label`.
8. Don’t turn a status into a filled badge in a list or on a group; a badge is only for an unread count on a tab.
9. When a state changes while the person is looking, change it in place without animation, and announce it only if it needs the person (`pending`, `error`) through a `role="status"` region.

## Copy

| State | en | zh |
|---|---|---|
| Running | Running | 运行中 |
| Waiting | Waiting for approval | 待审批 |
| Group roll-up | 2 waiting for approval | 2 项待审批 |
| Failed | Failed | 失败 |
| Completed | Completed | 已完成 |
| Paused | Paused | 已暂停 |
| Machine | Online · Offline · Update needed | 在线 · 离线 · 需要更新 |

## References

- Carbon Design System, [Status indicators](https://carbondesignsystem.com/patterns/status-indicator-pattern/): shape, color and a label together; never color alone; the order of severity.
- GitHub Primer, [Notification messaging](https://primer.style/product/ui-patterns/notification-messaging/): states in context, quiet by default.
- WCAG 2.2, [Use of Color](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html).
