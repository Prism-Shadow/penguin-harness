## Summary

People learn a feature when they need it, not before. The first run shows where to start, with a few things to try. A new feature carries a New badge until it is first opened. A feature that needs a word of explanation gets one sentence beside it, once, with Got it to close it for good. No tour takes over the page, and no more than one tip shows at a time.

**Use when**

- The person opens the product for the first time, or a view with nothing in it yet.
- A feature is new since the person’s last visit, or is easy to miss.

**Don’t use when**

- A view is empty for another reason (no results, everything done): see [Empty states](/patterns/empty-states).
- The person must set something up before anything works (connect a provider): that is a form in the first-run view, see [Forms](/patterns/forms).
- Announcing a release: link to the changelog from the Help menu; don’t put it on the page.

## Components used

- [Empty](/docs/components/empty) and [Suggestions](/docs/components/suggestions): the first-run view, with prompts to try.
- [Badge](/docs/components/badge) with `variant="info"`: New, on the new control.
- [Popover](/docs/components/popover): the tip beside the feature, with a link and Got it.
- [Button](/docs/components/button): Got it, the only way the tip closes for good.

## States

| Moment | What shows | Until |
|---|---|---|
| First run | Where to start: one action and 3 or 4 prompts to try | The first session is created |
| New feature | A New badge on its control | It is first opened, or 30 days pass |
| Hard-to-find feature | One tip beside it, opened once, on the person’s first visit to that view | Got it; or the person uses the feature |
| Tip dismissed | Nothing | Never shown again, on any device |
| Later | The docs explain the feature, linked from Learn more | — |

## Behaviour rules

1. On the first run, show where to start in the space the content will take: one action and 3 or 4 example prompts the person can send as they are. Don’t ask for anything that isn’t needed yet.
2. Mark a new feature with `Badge variant="info"` reading New, on its control, until the person first opens it or 30 days pass. Put it on at most one control per view.
3. Explain a feature that needs it in one sentence beside the control, in a `Popover` anchored to it, with a link for more and Got it.
4. Show at most one tip at a time, and at most one per view per visit. Queue the rest for later visits.
5. Got it closes the tip for good; remember it per account, so it doesn’t come back on another machine. Escape or a click outside closes it for now.
6. Don’t show a tip about a feature the person has already used.
7. Never run a tour that steps through the page, dims it, or blocks it. A tip is non-modal and the page keeps working.
8. Don’t show a tip while the person is typing, while a run is waiting for their approval, or in the first seconds of a view (wait until they pause).
9. Every tip can be read again later in the docs; its Learn more links there. A tooltip only names the control.
10. Never explain the obvious ("Click Send to send"). If a control needs a tip to be found, consider moving it first.

## Copy

| Moment | en | zh |
|---|---|---|
| First run title | What should the agent work on? | 要让 Agent 做什么？ |
| Example prompt | Fix a failing test | 修复失败的测试 |
| New badge | New | 新 |
| Tip | In plan mode the agent proposes a plan before it edits files. | 在计划模式下，Agent 会先提出计划，再修改文件。 |
| Tip link | Learn more | 了解更多 |
| Dismiss | Got it | 知道了 |

## References

- GitHub Primer, [Feature onboarding](https://primer.style/product/ui-patterns/feature-onboarding/): announce a feature in context, one at a time, dismissible for good.
- Carbon Design System, [Empty states](https://carbondesignsystem.com/patterns/empty-states-pattern/): first-use states that show how to start.
- Nielsen Norman Group, [Onboarding tutorials vs. contextual help](https://www.nngroup.com/articles/onboarding-tutorials/): people skip tours and learn better from help in context.
