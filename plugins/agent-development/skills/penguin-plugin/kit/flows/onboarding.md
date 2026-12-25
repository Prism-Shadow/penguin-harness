# Onboarding

Teach a feature where it’s used, once, and let the person close it for good.

1. Where to start, with examples
2. New, until first opened
3. One sentence beside the feature
4. Got it closes it for good

## Guidelines

- On the first run, show where to start, with a few examples to try.
- Mark a new feature with a New badge until it is first opened.
- Explain a feature beside it, in one sentence, with a link for more.
- Show one tip at a time, and never show it again after Got it.
- Never block the page with a tour.

## Do and don’t

**Do**

The tip sits beside the control it explains.
**Don’t**

A tour covers the page on first open.
**Do**

Three examples show what to ask.
**Don’t**

An empty box leaves the person to guess what to ask.
**Do**

One New badge, on the one new thing.
**Don’t**

New on everything, so nothing stands out.

## Related

- [Popover](../popover.md)
- [Badge](../badge.md)
- [Suggestions](../suggestions.md)
- [Empty states](../flows/empty-states.md)
- [Keyboard shortcuts](../flows/keyboard-shortcuts.md)

## Full rules

The page shows the essentials; these are the complete rules, states, copy and references, for agents and reviewers.

### Summary

People learn a feature when they need it, not before. The first run shows where to start, with a few things to try. A new feature carries a New badge until it is first opened. A feature that needs a word of explanation gets one sentence beside it, once, with Got it to close it for good. No tour takes over the page, and no more than one tip shows at a time.

**Use when**

- The person opens the product for the first time, or a view with nothing in it yet.
- A feature is new since the person’s last visit, or is easy to miss.

**Don’t use when**

- A view is empty for another reason (no results, everything done): see [Empty states](../flows/empty-states.md).
- The person must set something up before anything works (connect a provider): that is a form in the first-run view, see [Forms](../flows/forms.md).
- Announcing a release: link to the changelog from the Help menu; don’t put it on the page.

### Components used

- [Empty](../empty.md) and [Suggestions](../suggestions.md): the first-run view, with prompts to try.
- [Badge](../badge.md) with `variant="info"`: New, on the new control.
- [Popover](../popover.md): the tip beside the feature, with a link and Got it.
- [Button](../button.md): Got it, the only way the tip closes for good.

### States

| Moment | What shows | Until |
|---|---|---|
| First run | Where to start: one action and 3 or 4 prompts to try | The first session is created |
| New feature | A New badge on its control | It is first opened, or 30 days pass |
| Hard-to-find feature | One tip beside it, opened once, on the person’s first visit to that view | Got it; or the person uses the feature |
| Tip dismissed | Nothing | Never shown again, on any device |
| Later | The docs explain the feature, linked from Learn more | — |

### Behaviour rules

1. On the first run, show where to start in the space the content will take: one action and 3 or 4 example prompts the person can send as they are. Don’t ask for anything that isn’t needed yet.
2. Mark a new feature with `Badge variant="info"` reading New, on its control, until the person first opens it or 30 days pass. Put it on at most one control per view.
3. Explain a feature that needs it in one sentence beside the control, in a `Popover` anchored to it, with a link for more and Got it.
4. Show at most one tip at a time, and at most one per view per visit. Queue the rest for later visits.
5. Got it closes the tip for good; remember it per account, so it doesn’t come back on another machine. Escape or a click outside closes it for now.
6. Don’t show a tip about a feature the person has already used.
7. Never run a tour that steps through the page, dims it, or blocks it. A tip is non-modal and the page keeps working.
8. Don’t show a tip while the person is typing, while a run is waiting for their approval, or in the first seconds of a view (wait until they pause).
9. Every tip can be read again later in the docs; its Learn more links there. A tooltip only names the control.
10. Never explain the obvious (“Click Send to send”). If a control needs a tip to be found, consider moving it first.

### Copy

| Moment | en | zh |
|---|---|---|
| First run title | What should the agent work on? | 要让 Agent 做什么？ |
| Example prompt | Fix a failing test | 修复失败的测试 |
| New badge | New | 新 |
| Tip | In plan mode the agent proposes a plan before it edits files. | 在计划模式下，Agent 会先提出计划，再修改文件。 |
| Tip link | Learn more | 了解更多 |
| Dismiss | Got it | 知道了 |
