---
category: productivity
still: '`true` where `(prefers-reduced-motion: reduce)` matches: nothing moves then until the user acts'
look:
- a desktop browser window with tabs, buttons and an address shows a purchasing site with a form; the waiting requests and the original message stand to the left of it;
- opening another request lets the pointer fill in the form field by field, and then it waits;
- where the message does not name something, the app asks for it instead of guessing;
- nothing is submitted before the button for it is pressed, and taking over makes the fields editable;
---
An Agent works through a purchase form on a website, in the user's own browser: it fills in what each message says, asks for what is missing, and never submits by itself.

## The app

- **Requests** as colleagues wrote them, four of them, each with its state.
- **The browser** is drawn as the one the user has on their desk, with their other tabs, and shows the company's purchasing site. The Agent's pointer goes from field to field and types; the words of the message that a value was read from are marked beside the window.
- **Approvers** follow from the amount: from $1,000 up, finance as well.
- **Take over** at any field and type yourself, then hand back: what was typed stays.
- **Confirm**: only the user submits. Where the message leaves something out, such as an amount that is not known yet, the Agent asks.

Browser and site are part of the page; the site stands for the user's own system: nothing is sent anywhere. Messages, vendors and amounts are samples.

## The files

| File | What it is |
|---|---|
| `app.tsx`, `app.css`, `strings.ts` | the workbench and its words |
| `requests.ts` | the messages, what is read from each, the form's fields, the rule for approvers |

{{build}}

| The user says | What to do |
|---|---|
| Do this in our own system | needs browser automation in PenguinHarness and the user signed in there by themselves. Learn the form first, fill in one request while they watch, and never submit without their word |
| Take the requests from our chat or mailbox | needs a channel or connection the user sets up with their own account. Until then they paste the messages in |
| Change who approves what | `approversOf` in `requests.ts` |
| Add a field | `FIELDS` and the form in `requests.ts`, its label in `strings.ts`, its input in `app.tsx` |
