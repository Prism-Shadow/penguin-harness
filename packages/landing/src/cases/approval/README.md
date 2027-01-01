---
category: productivity
still: "`true` where `(prefers-reduced-motion: reduce)` matches: nothing moves then until the user acts"
look:
  - the waiting requests stand on the left, a browser with a form in the middle, and the original message with the steps on the right;
  - opening another request lets the pointer fill in the form field by field, and then it waits;
  - where the message does not name something, the app asks for it instead of guessing;
  - nothing is submitted before the button for it is pressed, and taking over makes the fields editable;
---

An Agent works through a purchase form in a browser: it fills in what each message says, asks for what is missing, and never submits by itself.

## The app

- **Requests** as colleagues wrote them, four of them, each with its state.
- **The browser** shows the form. The Agent's pointer goes from field to field and types; the words of the message that a value was read from are marked beside it.
- **Approvers** follow from the amount.
- **Take over** at any field and type yourself, then hand back: what was typed stays.
- **Confirm**: only the user submits. Where the message leaves something out, such as an amount that is not known yet, the Agent asks.

The form is part of the page and stands for the user's own system: nothing is sent anywhere. Messages, vendors and amounts are samples.

## The files

| File                               | What it is                                                                      |
| ---------------------------------- | ------------------------------------------------------------------------------- |
| `app.tsx`, `app.css`, `strings.ts` | the workbench and its words, in both languages                                  |
| `requests.ts`                      | the messages, what is read from each, the form's fields, the rule for approvers |

{{build}}

| The user says                                                     | What to do                                                                                                                                                                             |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Do this in our own system (在我们自己的系统里做)                  | needs browser automation in PenguinHarness and the user signed in there by themselves. Learn the form first, fill in one request while they watch, and never submit without their word |
| Take the requests from our chat or mailbox (从群聊或邮箱读取申请) | needs a channel or connection the user sets up with their own account. Until then they paste the messages in                                                                           |
| Change who approves what (修改审批规则)                           | `approversOf` in `requests.ts`                                                                                                                                                         |
| Add a field (增加一个字段)                                        | `FIELDS` and the form in `requests.ts`, its label in `strings.ts`, its input in `app.tsx`                                                                                              |
